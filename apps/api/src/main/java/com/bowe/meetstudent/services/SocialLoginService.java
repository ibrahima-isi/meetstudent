package com.bowe.meetstudent.services;

import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.models.LoginResponse;
import com.bowe.meetstudent.models.SocialRegisterRequest;
import com.bowe.meetstudent.security.JwtIssuer;
import com.bowe.meetstudent.security.UserPrincipal;
import com.bowe.meetstudent.services.SocialAccountService.Identity;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Objects;

import static com.bowe.meetstudent.services.SocialProofService.*;

@Service
@RequiredArgsConstructor
public class SocialLoginService {
    public record Start(String url, String state, String verifier) {}
    public record Result(String status, String email, String proof, String accessToken, String refreshToken) {}
    private record Attempt(String provider, String lang, String purpose, Integer owner, Integer version, String sessionId,
                           String challenge, String nonce, Instant started) {}

    private final SocialAccountService accounts;
    private final SocialProofService proofs;
    private final OidcClient client;
    private final Clock clock;
    private final TransactionTemplate transactions;
    private final JwtIssuer jwt;
    private final RefreshTokenService sessions;
    // Single API instance. A restart invalidates unfinished redirects, never existing sessions.
    private final LinkedHashMap<String, Attempt> attempts = new LinkedHashMap<>();

    public Start start(String provider, String lang, String purpose, UserPrincipal principal) {
        boolean login = "login".equals(purpose);
        if (!login && principal == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        String verifier = secret();
        String state = secret();
        String nonce = secret();
        String challenge = digest(verifier);
        String url = client.authorizationUrl(provider, lang, state, nonce, challenge, !login);
        synchronized (attempts) {
            var now = clock.instant();
            while (!attempts.isEmpty() && !attempts.firstEntry().getValue().started().plusSeconds(600).isAfter(now)) {
                attempts.pollFirstEntry();
            }
            if (attempts.size() >= 10000) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
            }
            attempts.put(state, new Attempt(provider, lang, purpose, login ? null : principal.getId(),
                    login ? null : principal.getPasswordVersion(),
                    login ? null : principal.getSessionId(), challenge, nonce, now));
        }
        return new Start(url, state, verifier);
    }

    public Result exchange(String provider, String state, String verifier, String code, UserPrincipal principal) {
        Attempt attempt;
        synchronized (attempts) {
            attempt = attempts.get(state);
            if (attempt == null || !attempt.provider().equals(provider) || !attempt.started().plusSeconds(600).isAfter(clock.instant())
                    || !attempt.challenge().equals(digest(verifier))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
            if (attempt.owner() != null) {
                // Permit the original device to refresh its expired access token before consuming the code.
                if (principal == null) {
                    throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
                }
                if (!attempt.owner().equals(principal.getId())
                        || !Objects.equals(attempt.sessionId(), principal.getSessionId())
                        || !Objects.equals(attempt.version(), principal.getPasswordVersion())) {
                    throw new ResponseStatusException(HttpStatus.FORBIDDEN);
                }
            }
            attempts.remove(state);
        }
        var verified = client.exchange(provider, attempt.lang(), code, verifier, attempt.nonce(), attempt.owner() != null, attempt.started());
        var identity = new Identity(provider, verified.issuer(), verified.subject(), verified.email());
        return transactions.execute(tx -> finish(attempt, identity, principal));
    }

    private Result finish(Attempt attempt, Identity identity, UserPrincipal principal) {
        String status = attempt.purpose();
        if ("login".equals(status)) {
            var user = accounts.login(identity);
            if (user.isPresent()) {
                var tokens = issue(user.get());
                return new Result("authenticated", user.get().getEmail(), null, tokens.getAccessToken(), tokens.getRefreshToken());
            }
            status = accounts.requiresLink(identity) ? "link" : "register";
        } else if ("reauth".equals(status)) {
            accounts.verifyLinked(principal.getId(), identity);
        }
        String proof = proofs.issue(identity, status, attempt.owner() == null ? null : principal);
        return new Result(status, identity.email(), proof, null, null);
    }

    @Transactional
    public LoginResponse register(SocialRegisterRequest request) {
        var identity = proofs.consume(request.proof(), "register", null);
        return issue(accounts.register(identity, request));
    }

    @Transactional
    public void link(UserPrincipal principal, String proof, String currentPassword) {
        var identity = proofs.consume(proof, "link", principal);
        accounts.link(principal.getId(), identity, currentPassword);
    }

    private LoginResponse issue(UserEntity user) {
        var issued = sessions.createRefreshToken(user.getId(), user.getPasswordVersion());
        String role = user.getRole().getName();
        String access = jwt.issueToken(user.getId(), user.getEmail(),
                List.of(role.startsWith("ROLE_") ? role : "ROLE_" + role),
                user.getPasswordVersion(), issued.session().getSessionId());
        return LoginResponse.builder().accessToken(access).refreshToken(issued.token()).build();
    }
}

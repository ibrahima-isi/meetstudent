package com.bowe.meetstudent.services;

import com.bowe.meetstudent.entities.SocialProof;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.repositories.SocialProofRepository;
import com.bowe.meetstudent.security.UserPrincipal;
import com.bowe.meetstudent.services.SocialAccountService.Identity;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.util.Base64;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class SocialProofService {
    private final SocialProofRepository proofs;
    private final ObjectProvider<SocialAccountService> accounts;
    private final OidcClient client;
    private final Clock clock;
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Base64.Encoder ENCODER = Base64.getUrlEncoder().withoutPadding();

    static String secret() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return ENCODER.encodeToString(bytes);
    }

    static String digest(String value) {
        try {
            return ENCODER.encodeToString(MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    @Transactional
    public String issue(Identity identity, String purpose, UserPrincipal owner) {
        String token = secret();
        boolean reauth = "reauth".equals(purpose);
        var now = clock.instant();
        proofs.deleteExpired(now);
        proofs.save(SocialProof.builder()
                .digest(digest(token)).purpose(purpose)
                .userId(owner == null ? null : owner.getId())
                .sessionId(owner == null ? null : owner.getSessionId())
                .passwordVersion(owner == null ? null : owner.getPasswordVersion())
                .provider(identity.provider()).issuer(identity.issuer())
                .subject(identity.subject()).email(identity.email())
                .expiresAt(now.plus(Duration.ofMinutes(reauth ? 3 : 10))).build());
        return reauth ? "oidc:" + token : token;
    }

    /** Called in the same transaction as the action so a rejected form can be corrected. */
    @Transactional
    public Identity consume(String token, String purpose, UserPrincipal principal) {
        var grant = proofs.findByDigest(digest(token)).orElseThrow(SocialProofService::invalid);
        // A user can opt to sign in to an existing profile instead of completing signup.
        boolean signupToLink = "register".equals(grant.getPurpose()) && "link".equals(purpose);
        if (!valid(grant) || (!signupToLink && !grant.getPurpose().equals(purpose))) {
            throw invalid();
        }
        if (grant.getUserId() != null && (principal == null || !grant.getUserId().equals(principal.getId())
                || !Objects.equals(grant.getSessionId(), principal.getSessionId())
                || !Objects.equals(grant.getPasswordVersion(), principal.getPasswordVersion()))) {
            throw invalid();
        }
        proofs.delete(grant);
        return identity(grant);
    }

    @Transactional
    public boolean verifyReauthentication(UserEntity user, String currentPassword) {
        if (currentPassword == null || !currentPassword.startsWith("oidc:") || currentPassword.length() != 48) {
            return false;
        }
        var grant = proofs.findByDigest(digest(currentPassword.substring(5))).orElse(null);
        if (grant == null || !valid(grant) || !"reauth".equals(grant.getPurpose())
                || !Objects.equals(user.getId(), grant.getUserId())
                || !Objects.equals(user.getPasswordVersion(), grant.getPasswordVersion())) {
            return false;
        }
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        if (grant.getSessionId() != null && (authentication == null
                || !(authentication.getPrincipal() instanceof UserPrincipal principal)
                || !grant.getSessionId().equals(principal.getSessionId()))) {
            return false;
        }
        accounts.getObject().verifyLinked(user.getId(), identity(grant));
        proofs.delete(grant);
        return true;
    }

    private boolean valid(SocialProof grant) {
        return grant.getExpiresAt().isAfter(clock.instant()) && client.providers().contains(grant.getProvider());
    }

    private static Identity identity(SocialProof grant) {
        return new Identity(grant.getProvider(), grant.getIssuer(), grant.getSubject(), grant.getEmail());
    }

    private static ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }
}

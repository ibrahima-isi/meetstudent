package com.bowe.meetstudent.services;

import com.bowe.meetstudent.entities.enums.StaffInvitationState;
import com.bowe.meetstudent.entities.enums.UserTokenPurpose;
import com.bowe.meetstudent.exceptions.FieldValidationException;
import com.bowe.meetstudent.exceptions.InvalidActionTokenException;
import com.bowe.meetstudent.exceptions.TooManyRequestsException;
import com.bowe.meetstudent.mail.AccountEmailRequested;
import com.bowe.meetstudent.mail.EmailSender;
import com.bowe.meetstudent.mail.EmailType;
import com.bowe.meetstudent.mail.MailProperties;
import com.bowe.meetstudent.repositories.UserRepository;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Locale;
import java.util.UUID;

/**
 * Password reset by emailed single-use token. {@link #request} must be indistinguishable from the outside
 * whether the address belongs to an account, a limit applies or email delivery is disabled: it never throws
 * for those cases and returns nothing.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class PasswordResetService {

    static final int MIN_PASSWORD_LENGTH = 8;
    /** BCrypt only handles 72 bytes and the encoder throws beyond that. */
    static final int MAX_PASSWORD_BYTES = 72;

    private final UserRepository userRepository;
    private final UserTokenService userTokenService;
    private final RefreshTokenService refreshTokenService;
    private final PasswordEncoder passwordEncoder;
    private final EmailSender emailSender;
    private final MailProperties properties;
    private final ApplicationEventPublisher events;
    private final EntityManager entityManager;

    /**
     * Sends a reset link when the address belongs to an account and the limits allow it; otherwise does
     * nothing. An unknown address (or disabled mail) does one lookup and one hash, which is only a rough
     * stand-in: a known address also issues a token (several queries) so it stays a few milliseconds slower.
     * That difference is the residual timing oracle; Traefik's per-IP rate limit bounds how often it can be probed.
     */
    @Transactional
    public void request(String email, String lang) {
        // A list on purpose: case-variant duplicates must not throw (that would be a 500 and an oracle).
        var users = userRepository.findAllByEmailIgnoreCaseOrderByIdAsc(email);
        if (users.isEmpty() || !emailSender.isEnabled()) {
            dummyWork();
            return;
        }
        var user = users.get(0);
        if (StaffAccess.adminRole(user.getRole())) {
            // Re-read after the owner lock so a concurrent deactivation cannot issue a new link.
            if (userRepository.findByIdForUpdate(user.getId()).isEmpty()) {
                dummyWork();
                return;
            }
            entityManager.refresh(user);
        }
        if (!StaffAccess.active(user) || !email.equalsIgnoreCase(user.getEmail())
                || (user.getPassword() == null && !user.isEmailVerified())) {
            dummyWork();
            return;
        }
        try {
            var raw = userTokenService.issue(user, UserTokenPurpose.PASSWORD_RESET,
                    Duration.ofMinutes(properties.getTokens().getResetTtlMinutes()));
            var type = StaffAccess.adminRole(user.getRole()) ? EmailType.STAFF_PASSWORD_RESET : EmailType.PASSWORD_RESET;
            events.publishEvent(new AccountEmailRequested(type, user.getId(), user.getEmail(),
                    user.getFirstname(), normalizeLang(lang), raw));
        } catch (TooManyRequestsException ex) {
            log.info("Password reset email skipped (rate limit) userId={}", user.getId());
        }
    }

    /**
     * Sets a new password. Checks that need no token come first so a typo does not burn the link; then, in one
     * transaction: consume the token, write the password, burn the other reset links, end every refresh-token
     * session and mark the address verified (the link proved ownership of the mailbox).
     * Access tokens already issued are invalidated by the credential-version increment.
     */
    @Transactional
    public void confirm(String rawToken, String password, String confirmedPassword) {
        if (password == null || password.isBlank() || password.length() < MIN_PASSWORD_LENGTH) {
            throw new FieldValidationException("password", "Le mot de passe doit contenir au moins 8 caractères");
        }
        if (password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
            throw new FieldValidationException("password", "Le mot de passe ne doit pas dépasser 72 octets");
        }
        if (!password.equals(confirmedPassword)) {
            throw new FieldValidationException("confirmedPassword", "Les mots de passe ne correspondent pas");
        }
        var token = userTokenService.consumePasswordLink(rawToken);
        var user = token.getUser();
        var userId = user.getId();
        if (token.getPurpose() == UserTokenPurpose.STAFF_INVITATION) {
            if (!StaffAccess.adminRole(user.getRole()) || user.isStaffDisabled()
                    || user.getStaffInvitation() != StaffInvitationState.PENDING) {
                throw new InvalidActionTokenException();
            }
            user.setStaffInvitation(null);
            // Flush the activation before the bulk credential update to avoid overwriting the new password.
            userRepository.flush();
        } else if (!StaffAccess.active(user)) {
            throw new InvalidActionTokenException();
        } else if (user.getPassword() == null) {
            if (!user.isEmailVerified()) {
                throw new InvalidActionTokenException();
            }
            userRepository.suspendSocialLogins(userId);
        }
        // Targeted writes (not save): flushing a whole loaded row could overwrite a concurrent profile update.
        userRepository.updatePasswordAndRevokeSessions(userId, passwordEncoder.encode(password));
        userTokenService.consumeOutstanding(userId, UserTokenPurpose.PASSWORD_RESET);
        userTokenService.consumeOutstanding(userId, UserTokenPurpose.EMAIL_CHANGE);
        refreshTokenService.deleteByUserId(userId);
        userRepository.markEmailVerified(userId, token.getEmail());
    }

    /** Cheap placeholder (a random value and a SHA-256); it narrows, but does not remove, the timing gap. */
    private static void dummyWork() {
        UserTokenService.hash(UUID.randomUUID().toString());
    }

    private static String normalizeLang(String lang) {
        return lang != null && "en".equals(lang.strip().toLowerCase(Locale.ROOT)) ? "en" : "fr";
    }
}

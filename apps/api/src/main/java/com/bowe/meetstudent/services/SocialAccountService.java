package com.bowe.meetstudent.services;

import com.bowe.meetstudent.entities.SocialIdentity;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.entities.enums.ExpertStatus;
import com.bowe.meetstudent.exceptions.ConflictException;
import com.bowe.meetstudent.exceptions.FieldValidationException;
import com.bowe.meetstudent.mail.EmailType;
import com.bowe.meetstudent.mail.ExpertEmailRequested;
import com.bowe.meetstudent.models.SocialRegisterRequest;
import com.bowe.meetstudent.repositories.SocialIdentityRepository;
import com.bowe.meetstudent.repositories.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.List;
import java.util.Objects;
import java.util.Optional;

@Service
@Transactional
@RequiredArgsConstructor
@Slf4j
public class SocialAccountService {
    public record Identity(String provider, String issuer, String subject, String email) {}
    public record Methods(boolean hasPassword, List<String> linked, List<String> suspended) {}
    private record Registration(UserEntity user, String lang) {}

    private final SocialIdentityRepository identities;
    private final UserRepository users;
    private final UserService userService;
    private final PasswordEncoder encoder;
    private final ApplicationEventPublisher events;
    private final OidcClient client;
    private final EmailVerificationService verification;

    public Methods methods(int userId) {
        var user = lock(userId);
        var links = identities.findByUserIdOrderByProvider(userId);
        return new Methods(user.getPassword() != null,
                links.stream().filter(i -> !i.isSuspended()).map(SocialIdentity::getProvider).toList(),
                links.stream().filter(SocialIdentity::isSuspended).map(SocialIdentity::getProvider).toList());
    }

    public Optional<UserEntity> login(Identity identity) {
        return owner(identity).map(this::lock).filter(user -> active(user.getId(), identity));
    }

    public void verifyLinked(int userId, Identity identity) {
        lock(userId);
        if (!active(userId, identity)) {
            throw new AccessDeniedException("An active linked account is required");
        }
    }

    private boolean active(int userId, Identity identity) {
        return identities.findByUserIdAndProvider(userId, identity.provider())
                .filter(link -> !link.isSuspended() && matches(link, identity)).isPresent();
    }

    private boolean matches(SocialIdentity link, Identity identity) {
        return link.getIssuer().equals(identity.issuer()) && link.getSubject().equals(identity.subject());
    }

    private Optional<Integer> owner(Identity identity) {
        return identities.owner(identity.provider(), identity.issuer(), identity.subject());
    }

    public boolean requiresLink(Identity identity) {
        return owner(identity).isPresent() || emailOwner(identity.email()).isPresent();
    }

    private Optional<Integer> emailOwner(String email) {
        if (email == null || email.isBlank()) return Optional.empty();
        var matches = users.findAllByEmailIgnoreCaseOrderByIdAsc(email.strip());
        if (matches.size() > 1) {
            throw new ConflictException("Ambiguous address. Contact support.");
        }
        return matches.stream().findFirst().map(UserEntity::getId);
    }

    public UserEntity register(Identity identity, SocialRegisterRequest request) {
        if (!Boolean.TRUE.equals(request.termsAccepted())) {
            throw new FieldValidationException("termsAccepted", "Acceptez les conditions d’utilisation");
        }
        if (!Objects.equals(request.password(), request.confirmedPassword())) {
            throw new FieldValidationException("confirmedPassword", "Les mots de passe ne correspondent pas");
        }
        if (requiresLink(identity) || emailOwner(request.email()).isPresent()) {
            throw new ConflictException("Sign in to your account before linking");
        }
        var user = UserEntity.builder().firstname(request.firstname()).lastname(request.lastname())
                .email(request.email()).password(request.password()).qualification(request.qualification()).build();
        userService.registerPublic(user, request.role(), encoder);
        attach(user, identity);
        events.publishEvent(new Registration(user, request.lang()));
        if (user.getExpertStatus() == ExpertStatus.PENDING) {
            events.publishEvent(new ExpertEmailRequested(EmailType.EXPERT_REQUEST_RECEIVED, user.getId(),
                    user.getEmail(), user.getFirstname(), request.lang(), null));
        }
        return user;
    }

    public void link(int userId, Identity identity, String currentPassword) {
        var user = authenticatedOwner(userId, currentPassword);
        if (emailOwner(identity.email()).filter(id -> id != userId).isPresent()) {
            throw new ConflictException("Address belongs to another account");
        }
        var existing = identities.findByUserIdAndProvider(userId, identity.provider());
        if (existing.isPresent()) {
            if (!matches(existing.get(), identity)) {
                throw new ConflictException("Another identity is already linked for this provider");
            }
            existing.get().reactivate();
            return;
        }
        attach(user, identity);
    }

    private void attach(UserEntity user, Identity identity) {
        try {
            identities.saveAndFlush(new SocialIdentity(user, identity.provider(), identity.issuer(), identity.subject()));
        } catch (DataIntegrityViolationException ex) {
            throw new ConflictException("Identity already linked");
        }
    }

    public void unlink(int userId, String provider, String currentPassword) {
        var user = authenticatedOwner(userId, currentPassword);
        var link = identities.findByUserIdAndProvider(userId, provider)
                .orElseThrow(() -> new ConflictException("Provider is not linked"));
        if (user.getPassword() == null && identities.findByUserIdOrderByProvider(userId).stream()
                .noneMatch(i -> !i.isSuspended() && !provider.equals(i.getProvider())
                        && client.providers().contains(i.getProvider()))) {
            throw new ConflictException("Keep at least one sign-in method");
        }
        identities.delete(link);
    }

    private UserEntity authenticatedOwner(int userId, String currentPassword) {
        var user = lock(userId);
        if (currentPassword == null || !userService.currentPasswordMatches(user, currentPassword, encoder)) {
            throw new FieldValidationException("currentPassword", "Authentification requise");
        }
        return user;
    }

    private UserEntity lock(int userId) {
        return users.findByIdForUpdate(userId)
                .filter(u -> List.of("ROLE_STUDENT", "ROLE_EXPERT").contains(u.getRole().getName()))
                .orElseThrow(() -> new AccessDeniedException("Public account required"));
    }

    @TransactionalEventListener
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void verifyAfterRegistration(Registration registration) {
        try {
            verification.sendVerification(registration.user(), registration.lang());
        } catch (RuntimeException ex) {
            log.warn("Verification mail unavailable for userId={}", registration.user().getId());
        }
    }
}

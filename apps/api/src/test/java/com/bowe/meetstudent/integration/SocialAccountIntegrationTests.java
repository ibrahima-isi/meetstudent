package com.bowe.meetstudent.integration;

import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.entities.enums.ExpertStatus;
import com.bowe.meetstudent.entities.enums.UserTokenPurpose;
import com.bowe.meetstudent.exceptions.ConflictException;
import com.bowe.meetstudent.exceptions.FieldValidationException;
import com.bowe.meetstudent.exceptions.InvalidActionTokenException;
import com.bowe.meetstudent.models.SocialRegisterRequest;
import com.bowe.meetstudent.repositories.RoleRepository;
import com.bowe.meetstudent.repositories.UserRepository;
import com.bowe.meetstudent.repositories.UserTokenRepository;
import com.bowe.meetstudent.security.UserPrincipal;
import com.bowe.meetstudent.services.PasswordResetService;
import com.bowe.meetstudent.services.SocialProofService;
import com.bowe.meetstudent.services.UserService;
import com.bowe.meetstudent.services.SocialAccountService;
import com.bowe.meetstudent.services.SocialAccountService.Identity;
import com.bowe.meetstudent.services.UserTokenService;
import com.bowe.meetstudent.support.CapturingMailConfig;
import com.bowe.meetstudent.support.ResetStateExtension;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(properties = {
        "app.frontend-base-url=http://localhost:4200",
        "app.oidc.google.enabled=true", "app.oidc.google.client-id=test", "app.oidc.google.client-secret=test",
        "app.oidc.microsoft.enabled=true", "app.oidc.microsoft.client-id=test", "app.oidc.microsoft.client-secret=test"
})
@ActiveProfiles("test")
@ExtendWith(ResetStateExtension.class)
@Import(CapturingMailConfig.class)
class SocialAccountIntegrationTests {
    @Autowired SocialAccountService accounts;
    @Autowired SocialProofService proofs;
    @Autowired UserService userService;
    @Autowired PasswordEncoder encoder;
    @Autowired UserRepository users;
    @Autowired RoleRepository roles;
    @Autowired PasswordResetService resets;
    @Autowired UserTokenService tokens;
    @Autowired UserTokenRepository tokenRows;

    private static final String EMAIL = "owner@example.com";
    private static final Identity GOOGLE = new Identity("google", "https://accounts.google.com", "subject", EMAIL);
    private static final Identity MICROSOFT = new Identity("microsoft", "https://login.microsoftonline.com/tenant/v2.0", "other", "second@example.com");

    @BeforeEach
    void roles() {
        for (String name : new String[]{"ROLE_ADMIN", "ROLE_EXPERT", "ROLE_STUDENT"}) {
            roles.save(Role.builder().name(name).build());
        }
    }

    private UserEntity register(String password) {
        return accounts.register(GOOGLE, new SocialRegisterRequest("proof", "Ana", "Dia", EMAIL,
                "ROLE_EXPERT", "Law", password, password, "fr", true));
    }

    private String reauthenticate(UserEntity user) {
        var principal = UserPrincipal.builder().id(user.getId()).passwordVersion(user.getPasswordVersion()).build();
        return proofs.issue(GOOGLE, "reauth", principal);
    }

    @Test
    void passwordlessAccountRequiresFreshProofAndKeepsAtLeastOneUsableMethod() {
        var user = register(null);
        var id = user.getId();
        String proof = reauthenticate(user);
        assertThatThrownBy(() -> accounts.unlink(id, "google", proof)).isInstanceOf(ConflictException.class);
        accounts.link(id, MICROSOFT, proof);
        assertThatThrownBy(() -> accounts.unlink(id, "microsoft", proof)).isInstanceOf(FieldValidationException.class);
        accounts.unlink(id, "microsoft", reauthenticate(user));
        assertThat(accounts.methods(id).linked()).containsExactly("google");
        userService.patch(id, UserEntity.builder().password("Secret123").build(), encoder, reauthenticate(user), false);
        assertThat(accounts.methods(id).hasPassword()).isTrue();
        assertThat(accounts.methods(id).suspended()).isEmpty();
    }

    @Test
    void stableIdentityPreservesThePendingExpertAndContactAddress() {
        var user = register(null);
        assertThat(user.getExpertStatus()).isEqualTo(ExpertStatus.PENDING);
        assertThat(user.isEmailVerified()).isFalse();
        assertThat(accounts.methods(user.getId()).hasPassword()).isFalse();
        var moved = new Identity("google", GOOGLE.issuer(), GOOGLE.subject(), "new@example.com");
        assertThat(accounts.login(moved).orElseThrow().getEmail()).isEqualTo(EMAIL);
        assertThatThrownBy(() -> accounts.unlink(user.getId(), "google", "wrong"))
                .isInstanceOf(FieldValidationException.class);
    }

    @Test
    void passwordAndProviderProofAreBothRequiredForLinking() {
        var user = register("Secret123");
        assertThatThrownBy(() -> accounts.link(user.getId(), MICROSOFT, "wrong"))
                .isInstanceOf(FieldValidationException.class);
        accounts.link(user.getId(), MICROSOFT, "Secret123");
        assertThat(accounts.methods(user.getId()).linked()).containsExactlyInAnyOrder("google", "microsoft");
        assertThat(accounts.login(MICROSOFT).orElseThrow().getEmail()).isEqualTo(EMAIL);
        accounts.unlink(user.getId(), "google", "Secret123");
        assertThat(accounts.login(GOOGLE)).isEmpty();
        assertThat(accounts.requiresLink(GOOGLE)).isTrue();
    }

    @Test
    void ambiguousAddressesAndAdministratorsCannotBeLinked() {
        var user = register("Secret123");
        var admin = users.save(UserEntity.builder().email("OWNER@example.com")
                .role(roles.findByName("ROLE_ADMIN").orElseThrow()).build());
        assertThatThrownBy(() -> accounts.requiresLink(new Identity("google", GOOGLE.issuer(), "another", EMAIL))).isInstanceOf(ConflictException.class);
        assertThatThrownBy(() -> accounts.link(admin.getId(), MICROSOFT, "wrong"))
                .isInstanceOf(AccessDeniedException.class);
        assertThat(accounts.login(GOOGLE).orElseThrow().getId()).isEqualTo(user.getId());
    }

    @Test
    void recoveryRequiresVerifiedContactAndSuspendsProviderUntilDoubleProof() {
        var user = register(null);
        long before = tokenRows.count();
        resets.request(EMAIL, "fr");
        assertThat(tokenRows.count()).isEqualTo(before);
        user.setEmailVerified(true);
        users.save(user);
        var reset = tokens.issue(user, UserTokenPurpose.PASSWORD_RESET, Duration.ofMinutes(30));
        resets.confirm(reset, "NewSecret", "NewSecret");
        assertThatThrownBy(() -> resets.confirm(reset, "NewSecret", "NewSecret"))
                .isInstanceOf(InvalidActionTokenException.class);
        assertThat(accounts.methods(user.getId()).suspended()).containsExactly("google");
        assertThat(accounts.login(GOOGLE)).isEmpty();
        assertThat(accounts.requiresLink(GOOGLE)).isTrue();
        accounts.link(user.getId(), GOOGLE, "NewSecret");
        assertThat(accounts.login(GOOGLE)).isPresent();
    }
}

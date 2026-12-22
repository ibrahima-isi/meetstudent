package com.bowe.meetstudent.integration.services;

import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.entities.enums.UserTokenPurpose;
import com.bowe.meetstudent.exceptions.InvalidActionTokenException;
import com.bowe.meetstudent.exceptions.TooManyRequestsException;
import com.bowe.meetstudent.mail.SendOutcome;
import com.bowe.meetstudent.repositories.RoleRepository;
import com.bowe.meetstudent.repositories.UserRepository;
import com.bowe.meetstudent.repositories.UserTokenRepository;
import com.bowe.meetstudent.services.PasswordResetService;
import com.bowe.meetstudent.services.StaffInvitationService;
import com.bowe.meetstudent.services.UserTokenService;
import com.bowe.meetstudent.support.CapturingEmailSender;
import com.bowe.meetstudent.support.CapturingMailConfig;
import com.bowe.meetstudent.support.ResetStateExtension;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;

import static com.bowe.meetstudent.entities.enums.StaffInvitationState.FAILED;
import static com.bowe.meetstudent.entities.enums.StaffInvitationState.PENDING;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(CapturingMailConfig.class)
@ExtendWith(ResetStateExtension.class)
class StaffInvitationIntegrationTests {
    private static final String EMAIL = "staff@example.test";
    private static final String PASSWORD = "Chosen-only-by-the-owner1";
    private static final String RESET = "/api/v1/auth/password-reset";

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private UserRepository users;
    @Autowired private RoleRepository roles;
    @Autowired private UserTokenRepository tokens;
    @Autowired private UserTokenService links;
    @Autowired private TransactionTemplate tx;
    @Autowired private PasswordEncoder encoder;
    @Autowired private StaffInvitationService invitations;
    @Autowired private PasswordResetService resets;
    @Autowired private CapturingEmailSender mail;
    private int id;

    @BeforeEach
    void setUp() {
        mail.clear();
        var role = roles.save(Role.builder().name("ROLE_ADMIN").build());
        id = users.save(UserEntity.builder().email(EMAIL).password(encoder.encode("unusable"))
                .role(role).staffPermissions("CATALOGUE_VIEW").staffInvitation(PENDING).build()).getId();
    }

    @AfterEach
    void clearMail() {
        mail.clear();
    }

    private UserEntity account() {
        return users.findById(id).orElseThrow();
    }

    private String invite() {
        tx.executeWithoutResult(status -> invitations.issue(account()));
        return CapturingEmailSender.extractToken(mail.last());
    }

    private void endCooldown() {
        var first = tokens.findAll().getFirst();
        first.setIssuedAt(first.getIssuedAt().minusSeconds(120));
        tokens.save(first);
    }

    private void reject(String raw) {
        assertThatThrownBy(() -> resets.confirm(raw, PASSWORD, PASSWORD)).isInstanceOf(InvalidActionTokenException.class);
    }

    @Test
    void sendsOnlyAfterCommitAndTheResetPageAcceptsExactlyOnce() throws Exception {
        tx.executeWithoutResult(status -> {
            invitations.issue(account());
            assertThat(mail.all()).isEmpty();
            status.setRollbackOnly();
        });
        assertThat(mail.all()).isEmpty();
        assertThat(tokens.count()).isZero();

        var raw = invite();
        assertThat(mail.all()).hasSize(1);
        var message = mail.last();
        assertThat(message.to()).isEqualTo(EMAIL);
        assertThat(message.subject()).containsIgnoringCase("invitation");
        assertThat(message.text()).contains("http://localhost:4200/fr/reset-password#token=" + raw, "1 heure");
        assertThat(message.html()).contains("/fr/reset-password#token=" + raw, "backoffice MeetStudent");
        assertThat(message.toString()).doesNotContain(raw, EMAIL);
        assertThat(raw).hasSize(43);
        var token = tokens.findAll().getFirst();
        assertThat(token.getPurpose().name()).isEqualTo("STAFF_INVITATION");
        assertThat(token.getTokenHash()).matches("[a-f0-9]{64}").isNotEqualTo(raw);
        assertThat(Duration.between(token.getIssuedAt(), token.getExpiresAt())).isEqualTo(Duration.ofHours(1));
        assertThat(account().getStaffInvitation()).isEqualTo(PENDING);
        var body = json.writeValueAsString(Map.of("token", raw, "password", PASSWORD, "confirmedPassword", PASSWORD));
        mvc.perform(post(RESET + "/confirm").contentType(APPLICATION_JSON).content(body))
                .andExpect(status().isNoContent()).andExpect(content().string(""));
        var accepted = account();
        assertThat(accepted.getStaffInvitation()).isNull();
        assertThat(accepted.isEmailVerified()).isTrue();
        assertThat(accepted.getPasswordVersion()).isOne();
        assertThat(encoder.matches(PASSWORD, accepted.getPassword())).isTrue();
        assertThat(accepted.getStaffPermissions()).isEqualTo("CATALOGUE_VIEW");
        mvc.perform(post(RESET + "/confirm").contentType(APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.token").value("Lien invalide ou expiré"));
        invitations.deliveryFailed(id, raw);
        assertThat(account().getStaffInvitation()).isNull();
    }

    @Test
    void blankPasswordCannotActivateStaffOrConsumeTheLink() throws Exception {
        var raw = invite();
        String spaces = " ".repeat(8);
        var body = json.writeValueAsString(Map.of("token", raw, "password", spaces, "confirmedPassword", spaces));
        mvc.perform(post(RESET + "/confirm").contentType(APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.password").exists());
        assertThat(account().getStaffInvitation()).isEqualTo(PENDING);
        resets.confirm(raw, PASSWORD, PASSWORD);
        assertThat(account().getStaffInvitation()).isNull();
    }

    @Test
    void expiredInvitationDoesNotActivateStaff() {
        var raw = invite();
        var token = tokens.findAll().getFirst();
        token.setExpiresAt(Instant.EPOCH);
        tokens.save(token);
        reject(raw);
        assertThat(account().getStaffInvitation()).isEqualTo(PENDING);
        assertThat(account().isEmailVerified()).isFalse();
    }

    @Test
    void resendIsLimitedAndInvalidatesPreviousLinksAndStaleFailureReports() {
        var old = invite();
        assertThatThrownBy(this::invite).isInstanceOf(TooManyRequestsException.class);
        assertThat(mail.all()).hasSize(1);
        endCooldown();
        var fresh = invite();
        reject(old);
        invitations.deliveryFailed(id, old);
        assertThat(account().getStaffInvitation()).isEqualTo(PENDING);
        resets.confirm(fresh, PASSWORD, PASSWORD);
        assertThat(account().getStaffInvitation()).isNull();
    }

    @ParameterizedTest
    @EnumSource(value = SendOutcome.class, names = {"FAILED", "REJECTED", "DISABLED", "LOGGED"})
    void nonDeliveryPersistsFailureAndOnlyAResendCanActivateStaff(SendOutcome outcome) {
        mail.respondWith(outcome);
        var raw = invite();
        assertThat(account().getStaffInvitation()).isEqualTo(FAILED);
        reject(raw);
        endCooldown();
        mail.clear();
        var fresh = invite();
        assertThat(account().getStaffInvitation()).isEqualTo(PENDING);
        resets.confirm(fresh, PASSWORD, PASSWORD);
        assertThat(account().getStaffInvitation()).isNull();
    }

    @Test
    void senderExceptionDoesNotUndoAccountCreationOrLeaveALiveLink() {
        mail.throwOnSend(new IllegalStateException("private SMTP error"));
        var raw = invite();
        assertThat(account().getStaffInvitation()).isEqualTo(FAILED);
        assertThat(tokens.findAll().getFirst().getConsumedAt()).isNotNull();
        reject(raw);
    }

    @Test
    void publicPasswordResetCannotBypassPendingOrDisabledState() throws Exception {
        var raw = invite();
        mail.clear();
        mvc.perform(post(RESET + "/request").contentType(APPLICATION_JSON).content(json.writeValueAsString(Map.of("email", EMAIL))))
                .andExpect(status().isAccepted());
        assertThat(mail.all()).isEmpty();
        var reset = links.issue(account(), UserTokenPurpose.PASSWORD_RESET, Duration.ofHours(1));
        reject(reset);
        var user = account();
        user.setStaffDisabled(true);
        users.save(user);
        reject(raw);
        invitations.deliveryFailed(id, raw);
        assertThat(account().getStaffInvitation()).isEqualTo(PENDING);
        user.setStaffInvitation(null);
        users.save(user);
        reject(reset);
        tokens.deleteAll();
        resets.request(EMAIL, "fr");
        assertThat(mail.all()).isEmpty();
        assertThat(account().getPasswordVersion()).isZero();
    }

    @Test
    void changingRoleOrAddressMakesAnExistingInvitationInvalid() {
        var raw = invite();
        var user = account();
        user.setEmail("changed@example.test");
        users.save(user);
        reject(raw);
        user.setEmail(EMAIL);
        user.setRole(roles.save(Role.builder().name("ROLE_STUDENT").build()));
        users.save(user);
        reject(raw);
        assertThat(account().getStaffInvitation()).isEqualTo(PENDING);
    }

    @Test
    void activeStaffCanUseTheNormalResetFlow() {
        var user = account();
        user.setStaffInvitation(null);
        users.save(user);
        resets.request(EMAIL, "fr");
        assertThat(mail.last().type().name()).isEqualTo("STAFF_PASSWORD_RESET");
        resets.confirm(CapturingEmailSender.extractToken(mail.last()), PASSWORD, PASSWORD);
        assertThat(encoder.matches(PASSWORD, account().getPassword())).isTrue();
    }
}

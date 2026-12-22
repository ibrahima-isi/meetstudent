package com.bowe.meetstudent.integration.controllers;

import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.exceptions.ConflictException;
import com.bowe.meetstudent.exceptions.InvalidActionTokenException;
import com.bowe.meetstudent.repositories.RefreshTokenRepository;
import com.bowe.meetstudent.repositories.RoleRepository;
import com.bowe.meetstudent.repositories.UserRepository;
import com.bowe.meetstudent.repositories.UserTokenRepository;
import com.bowe.meetstudent.services.EmailChangeService;
import com.bowe.meetstudent.services.UserService;
import com.bowe.meetstudent.support.CapturingEmailSender;
import com.bowe.meetstudent.support.CapturingMailConfig;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Non-transactional on purpose (the confirmation mail is sent after commit). The signed-in user asks for a
 * new address with their current password; the address only replaces the old one once the link mailed to it
 * is opened, and until then the old address keeps working for sign-in.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(CapturingMailConfig.class)
class EmailChangeIntegrationTests {

    private static final String PASSWORD = "S3cure-test-pass";
    private static final String INVALID = "Lien invalide ou expiré";

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private CapturingEmailSender mailbox;
    @Autowired private UserRepository userRepository;
    @Autowired private UserTokenRepository userTokenRepository;
    @Autowired private RefreshTokenRepository refreshTokenRepository;
    @Autowired private RoleRepository roleRepository;
    @Autowired private UserService userService;
    @Autowired private EmailChangeService emailChanges;
    @Autowired private TransactionTemplate transactions;
    @Autowired private PasswordEncoder passwordEncoder;

    @Autowired private com.bowe.meetstudent.security.JwtProperties jwtProperties;

    @BeforeEach
    void setUp() {
        mailbox.clear();
        role("ROLE_STUDENT"); // Also needed by tests that register through the public endpoint.
    }

    @AfterEach
    void cleanUp() {
        mailbox.clear();
        userTokenRepository.deleteAll();
        refreshTokenRepository.deleteAll();
        userRepository.deleteAll();
    }

    // ---- helpers ----

    private static String uniqueEmail() {
        return "change-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
    }

    private UserEntity user(String email) {
        return user(email, "ROLE_STUDENT");
    }

    private Role role(String roleName) {
        return roleRepository.findByName(roleName)
                .orElseGet(() -> roleRepository.save(Role.builder().name(roleName).description(roleName).build()));
    }

    private UserEntity user(String email, String roleName) {
        return userService.saveUser(UserEntity.builder().firstname("Jane").lastname("Doe").email(email)
                .password(PASSWORD).role(role(roleName)).emailVerified(true).build(), passwordEncoder);
    }

    private String bearer(String email) throws Exception {
        var body = mockMvc.perform(post("/api/v1/auth").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return "Bearer " + objectMapper.readTree(body).get("accessToken").asText();
    }

    private void loginFails(String email) throws Exception {
        mockMvc.perform(post("/api/v1/auth").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isUnauthorized());
    }

    private MockHttpServletRequestBuilder requestChange(int userId, String auth, String newEmail, String password, String lang) {
        return post("/api/v1/users/" + userId + "/email-change").header("Authorization", auth)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"newEmail\":\"" + newEmail + "\",\"currentPassword\":\"" + password + "\""
                        + (lang == null ? "" : ",\"lang\":\"" + lang + "\"") + "}");
    }

    private MockHttpServletRequestBuilder confirm(String token) {
        return post("/api/v1/auth/email-change/confirm").contentType(MediaType.APPLICATION_JSON)
                .content("{\"token\":\"" + token + "\"}");
    }

    private void pendingIs(int userId, String auth, String expected) throws Exception {
        var request = mockMvc.perform(get("/api/v1/users/" + userId + "/email-change").header("Authorization", auth))
                .andExpect(status().isOk());
        if (expected == null) {
            request.andExpect(jsonPath("$.pendingEmail").doesNotExist());
        } else {
            request.andExpect(jsonPath("$.pendingEmail").value(expected));
        }
    }

    @Test
    void passwordChangeCancelsPendingEmailAndResetLinks() throws Exception {
        var email = uniqueEmail();
        var user = user(email);
        var auth = bearer(email);
        mockMvc.perform(requestChange(user.getId(), auth, uniqueEmail(), PASSWORD, "fr"))
                .andExpect(status().isAccepted());
        var emailToken = CapturingEmailSender.extractToken(mailbox.last());
        mockMvc.perform(post("/api/v1/auth/password-reset/request").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(java.util.Map.of("email", email))))
                .andExpect(status().isAccepted());
        var resetToken = CapturingEmailSender.extractToken(mailbox.last());
        mockMvc.perform(patch("/api/v1/users/" + user.getId()).header("Authorization", auth)
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(java.util.Map.of("password", "Changed-pass-123", "currentPassword", PASSWORD))))
                .andExpect(status().isOk());
        mockMvc.perform(confirm(emailToken)).andExpect(status().isBadRequest());
        mockMvc.perform(post("/api/v1/auth/password-reset/confirm").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(java.util.Map.of("token", resetToken,
                        "password", "Another-pass-123", "confirmedPassword", "Another-pass-123"))))
                .andExpect(status().isBadRequest());
    }

    @Test
    void confirmationRevokesEveryOldSessionButTheRequestDoesNot() throws Exception {
        var oldEmail = uniqueEmail();
        var newEmail = uniqueEmail();
        var user = user(oldEmail);
        var sessionBody = mockMvc.perform(post("/api/v1/auth").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(java.util.Map.of("username", oldEmail, "password", PASSWORD))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        var session = objectMapper.readTree(sessionBody);
        var firstAccess = "Bearer " + session.get("accessToken").asText();
        var secondBody = mockMvc.perform(post("/api/v1/auth").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(java.util.Map.of("username", oldEmail, "password", PASSWORD))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        var second = objectMapper.readTree(secondBody);
        var otherAccess = "Bearer " + second.get("accessToken").asText();
        mockMvc.perform(requestChange(user.getId(), otherAccess, newEmail, PASSWORD, "fr"))
                .andExpect(status().isAccepted());
        var token = CapturingEmailSender.extractToken(mailbox.last());
        mockMvc.perform(get("/api/v1/users/id/" + user.getId()).header("Authorization", firstAccess))
                .andExpect(status().isOk());
        mockMvc.perform(confirm(token)).andExpect(status().isNoContent());
        for (var access : java.util.List.of(firstAccess, otherAccess)) {
            mockMvc.perform(get("/api/v1/users/id/" + user.getId()).header("Authorization", access))
                    .andExpect(status().isUnauthorized());
        }
        for (var credentials : java.util.List.of(session, second)) {
            mockMvc.perform(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(java.util.Map.of("refreshToken", credentials.get("refreshToken").asText()))))
                    .andExpect(status().isUnauthorized());
        }
        loginFails(oldEmail);
        mockMvc.perform(get("/api/v1/users/id/" + user.getId()).header("Authorization", bearer(newEmail)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.email").value(newEmail));
    }

    @ParameterizedTest
    @ValueSource(strings = {"ROLE_STUDENT", "ROLE_EXPERT", "ROLE_ADMIN"})
    void legacySessionsRemainCompatibleUntilEmailConfirmationForEveryRole(String roleName) throws Exception {
        var role = role(roleName);
        var oldEmail = uniqueEmail();
        var newEmail = uniqueEmail();
        var user = userService.saveUser(UserEntity.builder().email(oldEmail).password(PASSWORD).role(role).build(), passwordEncoder);
        var legacy = com.auth0.jwt.JWT.create().withSubject(user.getId().toString())
                .withClaim("email", oldEmail).withClaim("roles", java.util.List.of(roleName))
                .withExpiresAt(java.time.Instant.now().plusSeconds(300))
                .sign(com.auth0.jwt.algorithms.Algorithm.HMAC256(jwtProperties.getSecretKey()));
        var legacyRefresh = UUID.randomUUID().toString();
        refreshTokenRepository.save(com.bowe.meetstudent.entities.RefreshToken.builder().user(user)
                .sessionId(java.util.UUID.randomUUID()).lastActivity(java.time.Instant.now()).legacy(true)
                .token(AuthIntegrationTests.sha256Hex(legacyRefresh)).expiryDate(java.time.Instant.now().plusSeconds(300)).build());
        var auth = "Bearer " + legacy;
        mockMvc.perform(requestChange(user.getId(), auth, newEmail, PASSWORD, "fr")).andExpect(status().isAccepted());
        var token = CapturingEmailSender.extractToken(mailbox.last());
        mockMvc.perform(get("/api/v1/users/id/" + user.getId()).header("Authorization", auth)).andExpect(status().isOk());
        var rotated = mockMvc.perform(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(java.util.Map.of("refreshToken", legacyRefresh))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        mockMvc.perform(confirm(token)).andExpect(status().isNoContent());
        mockMvc.perform(get("/api/v1/users/id/" + user.getId()).header("Authorization", auth)).andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(java.util.Map.of("refreshToken", objectMapper.readTree(rotated).get("refreshToken").asText()))))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/users/id/" + user.getId()).header("Authorization", bearer(newEmail))).andExpect(status().isOk());
    }

    // ---- requesting a change ----

    @Test
    void requestingAChangeMailsTheNewAddressOnlyAndLeavesTheAccountUntouched() throws Exception {
        var oldEmail = uniqueEmail();
        var newEmail = uniqueEmail();
        var user = user(oldEmail);
        var auth = bearer(oldEmail);

        mockMvc.perform(requestChange(user.getId(), auth, newEmail, PASSWORD, null))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("accepted"));

        assertThat(mailbox.all()).hasSize(1);
        var message = mailbox.last();
        assertThat(message.to()).isEqualTo(newEmail);
        assertThat(message.text()).contains("http://localhost:4200/fr/verify-email#token=").contains("&type=change");
        assertThat(CapturingEmailSender.extractToken(message)).hasSize(43);

        assertThat(userRepository.findById(user.getId()).orElseThrow().getEmail()).isEqualTo(oldEmail);
        assertThat(userRepository.findById(user.getId()).orElseThrow().isEmailVerified()).isTrue();
        bearer(oldEmail); // the old address still signs in
        loginFails(newEmail); // the new one does not, yet
        pendingIs(user.getId(), auth, newEmail);
    }

    @Test
    void theEmailIsInTheLanguageAskedFor() throws Exception {
        var oldEmail = uniqueEmail();
        var user = user(oldEmail);

        mockMvc.perform(requestChange(user.getId(), bearer(oldEmail), uniqueEmail(), PASSWORD, "en"))
                .andExpect(status().isAccepted());

        assertThat(mailbox.last().text()).contains("http://localhost:4200/en/verify-email#token=");
    }

    @ParameterizedTest
    @ValueSource(strings = {"ROLE_STUDENT", "ROLE_ADMIN"})
    void aWrongCurrentPasswordIsRefusedAndNothingIsSent(String role) throws Exception {
        var oldEmail = uniqueEmail();
        var user = user(oldEmail, role);
        var auth = bearer(oldEmail);

        mockMvc.perform(requestChange(user.getId(), auth, uniqueEmail(), "not-the-password", null))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.currentPassword").exists());

        assertThat(mailbox.all()).isEmpty();
        assertThat(userTokenRepository.findAll()).isEmpty();
        pendingIs(user.getId(), auth, null);
    }

    @ParameterizedTest
    @ValueSource(strings = {"ROLE_STUDENT", "ROLE_ADMIN"})
    void anAddressAlreadyUsedByAnotherAccountIsRefusedWhateverItsCase(String role) throws Exception {
        var oldEmail = uniqueEmail();
        var taken = uniqueEmail();
        var user = user(oldEmail, role);
        user(taken);

        mockMvc.perform(requestChange(user.getId(), bearer(oldEmail), taken.toUpperCase(), PASSWORD, null))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.newEmail").value("Cet email est déjà utilisé"));

        assertThat(mailbox.all()).isEmpty();
    }

    @Test
    void theCurrentAddressIsNotAChange() throws Exception {
        var oldEmail = uniqueEmail();
        var user = user(oldEmail);

        mockMvc.perform(requestChange(user.getId(), bearer(oldEmail), oldEmail, PASSWORD, null))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.newEmail").exists());

        assertThat(mailbox.all()).isEmpty();
    }

    @Test
    void aMalformedAddressIsRefused() throws Exception {
        var oldEmail = uniqueEmail();
        var user = user(oldEmail);

        mockMvc.perform(requestChange(user.getId(), bearer(oldEmail), "not-an-email", PASSWORD, null))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.newEmail").exists());
    }

    @Test
    void aSecondRequestReplacesTheFirstOneAndItsLinkDies() throws Exception {
        var oldEmail = uniqueEmail();
        var first = uniqueEmail();
        var second = uniqueEmail();
        var user = user(oldEmail);
        var auth = bearer(oldEmail);

        mockMvc.perform(requestChange(user.getId(), auth, first, PASSWORD, null)).andExpect(status().isAccepted());
        var firstToken = CapturingEmailSender.extractToken(mailbox.last());
        mockMvc.perform(requestChange(user.getId(), auth, second, PASSWORD, null)).andExpect(status().isAccepted());
        var secondToken = CapturingEmailSender.extractToken(mailbox.last());

        pendingIs(user.getId(), auth, second);
        mockMvc.perform(confirm(firstToken)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.token").value(INVALID));
        mockMvc.perform(confirm(secondToken)).andExpect(status().isNoContent());
        assertThat(userRepository.findById(user.getId()).orElseThrow().getEmail()).isEqualTo(second);
    }

    // ---- confirming ----

    @Test
    void staffConfirmationNotifiesThePreviousAddressOnceWithoutDisclosingCredentialsOrTheNewAddress() throws Exception {
        var oldEmail = uniqueEmail();
        var newEmail = uniqueEmail();
        var admin = user(oldEmail, "ROLE_ADMIN");
        var auth = bearer(oldEmail);

        mockMvc.perform(requestChange(admin.getId(), auth, newEmail, PASSWORD, "fr")).andExpect(status().isAccepted());
        pendingIs(admin.getId(), auth, newEmail);
        assertThat(mailbox.all()).hasSize(1);
        assertThat(mailbox.last().to()).isEqualTo(newEmail);
        assertThat(mailbox.last().type().name()).isEqualTo("STAFF_EMAIL_CHANGE");
        assertThat(mailbox.last().text()).contains("/fr/verify-email#token=", "&type=change");
        var token = CapturingEmailSender.extractToken(mailbox.last());

        mockMvc.perform(confirm(token)).andExpect(status().isNoContent());
        assertThat(mailbox.all()).hasSize(2);
        assertThat(userRepository.findById(admin.getId()).orElseThrow().getStaffRevision())
                .isEqualTo(admin.getStaffRevision() + 1);
        var notice = mailbox.last();
        assertThat(notice.to()).isEqualTo(oldEmail);
        assertThat(notice.replyTo()).isNull();
        assertThat(notice.subject()).contains("MeetStudent");
        assertThat(notice.text()).contains("contactez");
        assertThat(notice.html()).contains("contactez");
        assertThat(notice.subject() + notice.text() + notice.html())
                .doesNotContain(newEmail, token, PASSWORD, "http", "href=", "token=");
        mockMvc.perform(confirm(token)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.token").value(INVALID));
        assertThat(mailbox.all()).hasSize(2);
    }

    @Test
    void returningToThePreviousAddressDoesNotReviveItsPasswordResetLinks() throws Exception {
        var admin = user(uniqueEmail(), "ROLE_ADMIN");
        mockMvc.perform(post("/api/v1/auth/password-reset/request").contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(java.util.Map.of("email", admin.getEmail()))))
                .andExpect(status().isAccepted());
        var reset = CapturingEmailSender.extractToken(mailbox.last());
        for (var address : java.util.List.of(uniqueEmail(), admin.getEmail())) {
            emailChanges.request(admin.getId(), address, PASSWORD, "fr");
            emailChanges.confirm(CapturingEmailSender.extractToken(mailbox.last()));
        }

        mockMvc.perform(post("/api/v1/auth/password-reset/confirm").contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(java.util.Map.of("token", reset,
                                "password", "Another-pass-123", "confirmedPassword", "Another-pass-123"))))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.token").value(INVALID));
    }

    @Test
    void anExpiredStaffLinkDoesNotChangeTheAccountOrNotifyTheOldAddress() throws Exception {
        var admin = user(uniqueEmail(), "ROLE_ADMIN");
        var auth = bearer(admin.getEmail());
        mockMvc.perform(requestChange(admin.getId(), auth, uniqueEmail(), PASSWORD, "fr")).andExpect(status().isAccepted());
        var token = CapturingEmailSender.extractToken(mailbox.last());
        var saved = userTokenRepository.findAll().getFirst();
        saved.setExpiresAt(Instant.EPOCH);
        userTokenRepository.save(saved);

        mockMvc.perform(confirm(token)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.token").value(INVALID));
        pendingIs(admin.getId(), auth, null);
        assertThat(mailbox.all()).hasSize(1);
        assertThat(userRepository.findById(admin.getId()).orElseThrow().getEmail()).isEqualTo(admin.getEmail());
    }

    @Test
    void staffNoticeWaitsForCommitAndSenderFailureCannotUndoTheChange() throws Exception {
        var admin = user(uniqueEmail(), "ROLE_ADMIN");
        var newEmail = uniqueEmail();
        emailChanges.request(admin.getId(), newEmail, PASSWORD, "fr");
        var token = CapturingEmailSender.extractToken(mailbox.last());
        mailbox.clear();

        transactions.executeWithoutResult(status -> {
            emailChanges.confirm(token);
            assertThat(mailbox.all()).isEmpty();
            status.setRollbackOnly();
        });
        assertThat(mailbox.all()).isEmpty();
        assertThat(userRepository.findById(admin.getId()).orElseThrow().getEmail()).isEqualTo(admin.getEmail());

        mailbox.throwOnSend(new IllegalStateException("SMTP unavailable"));
        mockMvc.perform(confirm(token)).andExpect(status().isNoContent());
        assertThat(mailbox.all()).hasSize(1);
        assertThat(mailbox.last().to()).isEqualTo(admin.getEmail());
        assertThat(userRepository.findById(admin.getId()).orElseThrow().getEmail()).isEqualTo(newEmail);
    }

    @Test
    void concurrentConfirmationsCannotClaimCaseVariantsOfTheSameAddress() {
        var first = user(uniqueEmail(), "ROLE_ADMIN");
        var second = user(uniqueEmail(), "ROLE_ADMIN");
        var target = uniqueEmail();
        emailChanges.request(first.getId(), target, PASSWORD, "fr");
        var firstToken = CapturingEmailSender.extractToken(mailbox.last());
        emailChanges.request(second.getId(), target.toUpperCase(), PASSWORD, "fr");
        var secondToken = CapturingEmailSender.extractToken(mailbox.last());
        mailbox.clear();

        try (var pool = Executors.newSingleThreadExecutor()) {
            var other = transactions.execute(status -> {
                emailChanges.confirm(firstToken);
                var attempt = pool.submit(() -> emailChanges.confirm(secondToken));
                // The second claim must wait until the first commits before checking availability.
                assertThatThrownBy(() -> attempt.get(1, TimeUnit.SECONDS)).isInstanceOf(TimeoutException.class);
                return attempt;
            });
            assertThatThrownBy(() -> other.get(5, TimeUnit.SECONDS)).hasCauseInstanceOf(InvalidActionTokenException.class);
        }
        assertThat(userRepository.findByEmailIgnoreCase(target).orElseThrow().getId()).isEqualTo(first.getId());
        assertThat(mailbox.all()).hasSize(1);
        assertThat(mailbox.last().to()).isEqualTo(first.getEmail());
    }

    @Test
    void openingTheLinkSwapsTheAddressVerifiedAndTheOldOneStopsWorking() throws Exception {
        var oldEmail = uniqueEmail();
        var newEmail = uniqueEmail();
        var user = user(oldEmail);
        var auth = bearer(oldEmail);
        mockMvc.perform(requestChange(user.getId(), auth, newEmail, PASSWORD, null)).andExpect(status().isAccepted());
        var token = CapturingEmailSender.extractToken(mailbox.last());

        mockMvc.perform(confirm(token)).andExpect(status().isNoContent());

        assertThat(mailbox.all()).hasSize(1); // No staff notice for a student.
        var saved = userRepository.findById(user.getId()).orElseThrow();
        assertThat(saved.getEmail()).isEqualTo(newEmail);
        assertThat(saved.isEmailVerified()).isTrue();
        bearer(newEmail);
        loginFails(oldEmail);
        pendingIs(user.getId(), bearer(newEmail), null);
    }

    @Test
    void theLinkWorksOnlyOnce() throws Exception {
        var oldEmail = uniqueEmail();
        var user = user(oldEmail);
        mockMvc.perform(requestChange(user.getId(), bearer(oldEmail), uniqueEmail(), PASSWORD, null)).andExpect(status().isAccepted());
        var token = CapturingEmailSender.extractToken(mailbox.last());

        mockMvc.perform(confirm(token)).andExpect(status().isNoContent());
        mockMvc.perform(confirm(token)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.token").value(INVALID));
    }

    @Test
    void anUnknownTokenIsRefused() throws Exception {
        mockMvc.perform(confirm("A".repeat(43))).andExpect(status().isBadRequest()).andExpect(jsonPath("$.token").value(INVALID));
    }

    @Test
    void aVerificationTokenCannotConfirmAnEmailChange() throws Exception {
        var email = uniqueEmail();
        mockMvc.perform(post("/api/v1/users").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"firstname\":\"A\",\"lastname\":\"B\",\"email\":\"" + email + "\",\"password\":\"" + PASSWORD
                                + "\",\"confirmedPassword\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isCreated());
        var verificationToken = CapturingEmailSender.extractToken(mailbox.last());

        mockMvc.perform(confirm(verificationToken)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.token").value(INVALID));
    }

    @ParameterizedTest
    @ValueSource(strings = {"ROLE_STUDENT", "ROLE_ADMIN"})
    void ifSomeoneElseTookTheAddressMeanwhileTheLinkIsRefusedAndNothingChanges(String role) throws Exception {
        var oldEmail = uniqueEmail();
        var newEmail = uniqueEmail();
        var user = user(oldEmail, role);
        mockMvc.perform(requestChange(user.getId(), bearer(oldEmail), newEmail, PASSWORD, null)).andExpect(status().isAccepted());
        var token = CapturingEmailSender.extractToken(mailbox.last());
        user(newEmail);

        mockMvc.perform(confirm(token)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.token").value(INVALID));

        assertThat(userRepository.findById(user.getId()).orElseThrow().getEmail()).isEqualTo(oldEmail);
        assertThat(mailbox.all()).hasSize(1);
    }

    @Test
    void theSwapKillsAnOpenVerificationLinkForTheOldAddress() throws Exception {
        var oldEmail = uniqueEmail();
        mockMvc.perform(post("/api/v1/users").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"firstname\":\"A\",\"lastname\":\"B\",\"email\":\"" + oldEmail + "\",\"password\":\"" + PASSWORD
                                + "\",\"confirmedPassword\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isCreated());
        var verificationToken = CapturingEmailSender.extractToken(mailbox.last());
        var user = userRepository.findByEmailIgnoreCase(oldEmail).orElseThrow();
        mockMvc.perform(requestChange(user.getId(), bearer(oldEmail), uniqueEmail(), PASSWORD, null)).andExpect(status().isAccepted());
        mockMvc.perform(confirm(CapturingEmailSender.extractToken(mailbox.last()))).andExpect(status().isNoContent());

        mockMvc.perform(post("/api/v1/auth/email-verification/confirm").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + verificationToken + "\"}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void theDailyLimitOfRequestsIsEnforcedPerAccount() throws Exception {
        var oldEmail = uniqueEmail();
        var user = user(oldEmail);
        var auth = bearer(oldEmail);

        for (int i = 0; i < 5; i++) {
            mockMvc.perform(requestChange(user.getId(), auth, uniqueEmail(), PASSWORD, null)).andExpect(status().isAccepted());
        }
        mockMvc.perform(requestChange(user.getId(), auth, uniqueEmail(), PASSWORD, null))
                .andExpect(status().isTooManyRequests());

        assertThat(mailbox.all()).hasSize(5);
    }

    // ---- cancelling and resending ----

    @Test
    void cancellingDropsThePendingAddressAndKillsItsLink() throws Exception {
        var oldEmail = uniqueEmail();
        var user = user(oldEmail);
        var auth = bearer(oldEmail);
        mockMvc.perform(requestChange(user.getId(), auth, uniqueEmail(), PASSWORD, null)).andExpect(status().isAccepted());
        var token = CapturingEmailSender.extractToken(mailbox.last());

        mockMvc.perform(delete("/api/v1/users/" + user.getId() + "/email-change").header("Authorization", auth))
                .andExpect(status().isNoContent());

        pendingIs(user.getId(), auth, null);
        mockMvc.perform(confirm(token)).andExpect(status().isBadRequest());
    }

    @Test
    void aConcurrentResendCannotRestoreAnAddressBeingCancelled() {
        var admin = user(uniqueEmail(), "ROLE_ADMIN");
        var id = admin.getId();
        emailChanges.request(id, uniqueEmail(), PASSWORD, "fr");
        var saved = userTokenRepository.findAll().getFirst();
        saved.setIssuedAt(saved.getIssuedAt().minusSeconds(120)); // Outside the resend cooldown.
        userTokenRepository.save(saved);
        mailbox.clear();

        try (var pool = Executors.newSingleThreadExecutor()) {
            var resend = transactions.execute(status -> {
                emailChanges.cancel(id);
                var attempt = pool.submit(() -> emailChanges.resend(id, "fr"));
                assertThatThrownBy(() -> attempt.get(1, TimeUnit.SECONDS)).isInstanceOf(TimeoutException.class);
                return attempt;
            });
            assertThatThrownBy(() -> resend.get(5, TimeUnit.SECONDS)).hasCauseInstanceOf(ConflictException.class);
        }
        assertThat(emailChanges.pending(id)).isEmpty();
        assertThat(mailbox.all()).isEmpty();
    }

    @Test
    void resendingRightAfterTheRequestHitsTheCooldown() throws Exception {
        var oldEmail = uniqueEmail();
        var user = user(oldEmail);
        var auth = bearer(oldEmail);
        mockMvc.perform(requestChange(user.getId(), auth, uniqueEmail(), PASSWORD, null)).andExpect(status().isAccepted());

        mockMvc.perform(post("/api/v1/users/" + user.getId() + "/email-change/resend").header("Authorization", auth))
                .andExpect(status().isTooManyRequests());
    }

    @Test
    void resendingWithNothingPendingIsAConflict() throws Exception {
        var oldEmail = uniqueEmail();
        var user = user(oldEmail);

        mockMvc.perform(post("/api/v1/users/" + user.getId() + "/email-change/resend").header("Authorization", bearer(oldEmail)))
                .andExpect(status().isConflict());
    }

    // ---- access ----

    @Test
    void onlyTheOwnerMayUseTheEndpoints() throws Exception {
        var ownerEmail = uniqueEmail();
        var otherEmail = uniqueEmail();
        var owner = user(ownerEmail);
        user(otherEmail);
        var otherAuth = bearer(otherEmail);

        mockMvc.perform(requestChange(owner.getId(), otherAuth, uniqueEmail(), PASSWORD, null)).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/users/" + owner.getId() + "/email-change").header("Authorization", otherAuth)).andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/v1/users/" + owner.getId() + "/email-change").header("Authorization", otherAuth)).andExpect(status().isForbidden());
        assertThat(mailbox.all()).isEmpty();
    }

    @Test
    void anonymousCallersAreRefusedExceptForTheConfirmationLink() throws Exception {
        var user = user(uniqueEmail());

        mockMvc.perform(post("/api/v1/users/" + user.getId() + "/email-change").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"newEmail\":\"x@example.com\",\"currentPassword\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/users/" + user.getId() + "/email-change")).andExpect(status().isUnauthorized());
    }

    // ---- the profile update no longer changes the address ----

    @Test
    void theProfileUpdateRefusesADifferentAddressAndPointsToTheEmailChangeFlow() throws Exception {
        var oldEmail = uniqueEmail();
        var user = user(oldEmail);

        mockMvc.perform(patch("/api/v1/users/" + user.getId()).header("Authorization", bearer(oldEmail))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + uniqueEmail() + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.email").exists());

        assertThat(userRepository.findById(user.getId()).orElseThrow().getEmail()).isEqualTo(oldEmail);
    }

    @Test
    void theProfileUpdateAcceptsTheUnchangedAddressWhateverItsCase() throws Exception {
        var oldEmail = uniqueEmail();
        var user = user(oldEmail);

        mockMvc.perform(patch("/api/v1/users/" + user.getId()).header("Authorization", bearer(oldEmail))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"firstname\":\"Janet\",\"email\":\"" + oldEmail.toUpperCase() + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.firstname").value("Janet"))
                .andExpect(jsonPath("$.email").value(oldEmail));
    }
}

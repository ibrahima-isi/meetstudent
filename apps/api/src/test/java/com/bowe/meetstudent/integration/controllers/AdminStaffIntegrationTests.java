package com.bowe.meetstudent.integration.controllers;

import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.entities.enums.UserTokenPurpose;
import com.bowe.meetstudent.mail.SendOutcome;
import com.bowe.meetstudent.repositories.RoleRepository;
import com.bowe.meetstudent.repositories.UserTokenRepository;
import com.bowe.meetstudent.security.JwtIssuer;
import com.bowe.meetstudent.repositories.UserRepository;
import com.bowe.meetstudent.services.RefreshTokenService;
import com.bowe.meetstudent.services.UserTokenService;
import com.bowe.meetstudent.support.CapturingEmailSender;
import com.bowe.meetstudent.support.CapturingMailConfig;
import com.bowe.meetstudent.support.ResetStateExtension;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static com.bowe.meetstudent.TestDataUtil.mockUser;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(CapturingMailConfig.class)
@ExtendWith(ResetStateExtension.class)
class AdminStaffIntegrationTests {
    private static final String STAFF = "/api/v1/admin/staff";
    private static final String ADMIN = "ROLE_ADMIN";
    private static final String INVITE = """
            {"revision":0,"firstname":"Awa","lastname":"Sow","email":"invite@example.test",
             "fullAccess":false,"permissions":["CATALOGUE_VIEW","CATALOGUE_EDIT"]}
            """;
    private static final String EDIT = """
            {"revision":0,"firstname":"Demba","lastname":"Fall","fullAccess":false,"permissions":[]}
            """;
    @Autowired MockMvc mvc;
    @Autowired UserRepository users;
    @Autowired RoleRepository roles;
    @Autowired RefreshTokenService sessions;
    @Autowired UserTokenService tokens;
    @Autowired JdbcTemplate db;
    @Autowired ObjectMapper json;
    @Autowired CapturingEmailSender mail;
    @Autowired UserTokenRepository issued;
    @Autowired JwtIssuer jwt;

    @AfterEach
    void clearMailbox() {
        mail.clear();
    }

    private int account(String email, String role) {
        var savedRole = roles.findByName(role).orElseGet(() -> roles.save(Role.builder().name(role).build()));
        return users.save(UserEntity.builder().firstname("Fatou").lastname("Diop").email(email)
                .role(savedRole).emailVerified(true).build()).getId();
    }

    @Test
    void staleEditCannotRestoreFullAccessAfterDemotion() throws Exception {
        int actor = account("editor@example.test", ADMIN);
        int target = account("second@example.test", ADMIN);
        var path = STAFF + "/" + target;
        mvc.perform(patch(path).with(mockUser(actor, ADMIN)).contentType(APPLICATION_JSON).content(EDIT))
                .andExpect(status().isOk());
        mvc.perform(patch(path).with(mockUser(actor, ADMIN)).contentType(APPLICATION_JSON)
                        .content(EDIT.replace("false", "true")))
                .andExpect(status().isConflict());
        assertThat(users.findById(target).orElseThrow().getStaffPermissions()).isEmpty();
    }

    @Test
    void aDisabledAccountCannotBeReactivatedFromAnOutdatedPermissionsSnapshot() throws Exception {
        int actor = account("active@example.test", ADMIN);
        int target = restricted("disabled@example.test", "");
        db.update("update users set staff_disabled=true where id=?", target);
        var path = STAFF + "/" + target;
        mvc.perform(patch(path).with(mockUser(actor, ADMIN)).contentType(APPLICATION_JSON)
                        .content(EDIT.replace("false", "true"))).andExpect(status().isOk());
        mvc.perform(put(path + "/status").with(mockUser(actor, ADMIN)).contentType(APPLICATION_JSON)
                        .content("{\"revision\":0,\"enabled\":true}")).andExpect(status().isConflict());
        assertThat(users.findById(target).orElseThrow().isStaffDisabled()).isTrue();
    }

    @Test
    void staffOnlyDirectoryAndNoSilentPromotionOrDuplicate() throws Exception {
        var actor = account("admin@example.test", ADMIN);
        var student = account("Invite@example.test", "ROLE_STUDENT");
        mvc.perform(get(STAFF).with(mockUser(student, "ROLE_STUDENT"))).andExpect(status().isForbidden());
        mvc.perform(get(STAFF).with(mockUser(actor, ADMIN))).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].id").value(actor))
                .andExpect(jsonPath("$[0].status").value("ACTIVE")).andExpect(jsonPath("$[0].fullAccess").value(true))
                .andExpect(jsonPath("$[0].permissions").isEmpty());
        mvc.perform(post(STAFF).with(mockUser(actor, ADMIN)).contentType(APPLICATION_JSON).content(INVITE))
                .andExpect(status().isConflict());
        mvc.perform(patch(STAFF + "/" + student).with(mockUser(actor, ADMIN)).contentType(APPLICATION_JSON).content(EDIT))
                .andExpect(status().isNotFound());
        assertThat(users.findById(student).orElseThrow().getRole().getName()).isEqualTo("ROLE_STUDENT");
    }

    @Test
    void invitationIsPendingWithoutCredentialDisclosureAndResendIsThrottled() throws Exception {
        var actor = account("admin@example.test", ADMIN);
        var response = mvc.perform(post(STAFF).with(mockUser(actor, ADMIN)).contentType(APPLICATION_JSON).content(INVITE))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("PENDING"))
                .andExpect(jsonPath("$.fullAccess").value(false)).andExpect(jsonPath("$.permissions.length()").value(2))
                .andExpect(jsonPath("$.password").doesNotExist()).andExpect(jsonPath("$.token").doesNotExist())
                .andReturn().getResponse().getContentAsString();
        int id = json.readTree(response).get("id").asInt();
        var invited = users.findById(id).orElseThrow();
        assertThat(invited.isEmailVerified()).isFalse();
        assertThat(invited.getPassword()).startsWith("$2");
        mvc.perform(post(STAFF + "/" + id + "/resend").with(mockUser(actor, ADMIN)))
                .andExpect(status().isTooManyRequests());
        mvc.perform(post(STAFF).with(mockUser(actor, ADMIN)).contentType(APPLICATION_JSON).content(INVITE))
                .andExpect(status().isConflict());
        assertThat(db.queryForObject("select count(*) from staff_audit", Integer.class)).isEqualTo(1);
    }

    @Test
    void failedInvitationCanBeResentAndDisabledInviteCannotBeUsedAfterReactivation() throws Exception {
        int actor = restricted("manager@example.test", "STAFF_VIEW,STAFF_CREATE,STAFF_GRANT,STAFF_RESEND,STAFF_DEACTIVATE");
        mail.respondWith(SendOutcome.REJECTED);
        var body = INVITE.replace("[\"CATALOGUE_VIEW\",\"CATALOGUE_EDIT\"]", "[]");
        var response = mvc.perform(post(STAFF).with(mockUser(actor, ADMIN)).contentType(APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("FAILED"))
                .andExpect(jsonPath("$.fullAccess").value(false)).andExpect(jsonPath("$.permissions").isEmpty())
                .andReturn().getResponse().getContentAsString();
        int id = json.readTree(response).get("id").asInt();
        assertThat(users.findById(id).orElseThrow().getStaffPermissions()).isEmpty();
        var previous = issued.findAll().getFirst();
        previous.setIssuedAt(previous.getIssuedAt().minusSeconds(120));
        issued.save(previous);
        mail.clear();
        String endpoint = STAFF + "/" + id;
        mvc.perform(post(endpoint + "/resend").with(mockUser(actor, ADMIN)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("PENDING"));
        assertThat(mail.last().to()).isEqualTo("invite@example.test");
        mvc.perform(put(endpoint + "/status").with(mockUser(actor, ADMIN)).contentType(APPLICATION_JSON)
                .content("{\"revision\":1,\"enabled\":false}")).andExpect(status().isOk());
        mvc.perform(post(endpoint + "/resend").with(mockUser(actor, ADMIN))).andExpect(status().isConflict());
        mvc.perform(put(endpoint + "/status").with(mockUser(actor, ADMIN)).contentType(APPLICATION_JSON)
                .content("{\"revision\":2,\"enabled\":true}")).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("FAILED"));
        assertThat(tokens.openAddress(id, UserTokenPurpose.STAFF_INVITATION)).isEmpty();
        assertThat(db.queryForList("select action from staff_audit order by id", String.class))
                .containsExactly("INVITE", "RESEND", "DISABLE", "ENABLE");
    }

    @Test
    void rejectsAmbiguousOrIncompleteGrantsAndInvalidNames() throws Exception {
        var actor = account("admin@example.test", ADMIN);
        for (var body : new String[]{INVITE.replace("\"CATALOGUE_VIEW\",", ""),
                INVITE.replace("false", "true"), INVITE.replace("false", "null"), INVITE.replace("false", "0"),
                INVITE.replace("Awa", "x".repeat(101)), INVITE.replace("Sow", " "),
                INVITE.replace("\"CATALOGUE_EDIT\"", "1"), INVITE.replace("CATALOGUE_EDIT", "UNKNOWN")}) {
            mvc.perform(post(STAFF).with(mockUser(actor, ADMIN)).contentType(APPLICATION_JSON).content(body))
                    .andExpect(status().isBadRequest());
        }
        assertThat(users.count()).isEqualTo(1);
    }

    private int restricted(String email, String permissions) {
        int id = account(email, ADMIN);
        db.update("update users set staff_permissions = ? where id = ?", permissions, id);
        return id;
    }

    @Test
    void cannotEscalateTargetSelfOrGrantBeyondOwnAuthority() throws Exception {
        var full = account("admin@example.test", ADMIN);
        var manager = restricted("manager@example.test","STAFF_VIEW,STAFF_CREATE,STAFF_EDIT,STAFF_GRANT,STAFF_DEACTIVATE");
        var peer = restricted("peer@example.test", "MESSAGES_VIEW");
        var viewer = restricted("viewer@example.test", "");
        for (int id : new int[]{full, peer, manager}) {
            mvc.perform(patch(STAFF + "/" + id).with(mockUser(manager, ADMIN)).contentType(APPLICATION_JSON).content(EDIT))
                    .andExpect(status().isForbidden());
            mvc.perform(put(STAFF + "/" + id + "/status").with(mockUser(manager, ADMIN))
                    .contentType(APPLICATION_JSON).content("{\"revision\":0,\"enabled\":false}")).andExpect(status().isForbidden());
        }
        for (String body : new String[]{EDIT.replace("false", "true"), INVITE}) {
            mvc.perform(patch(STAFF + "/" + viewer).with(mockUser(manager, ADMIN)).contentType(APPLICATION_JSON).content(body))
                    .andExpect(status().isForbidden());
        }
        mvc.perform(post(STAFF).with(mockUser(manager, ADMIN)).contentType(APPLICATION_JSON).content(INVITE))
                .andExpect(status().isForbidden());
        assertThat(db.queryForObject("select count(*) from staff_audit", Integer.class)).isZero();
    }

    @Test
    void editingNamesAloneNeedsNoGrantAndCannotOverwriteOtherFields() throws Exception {
        var editor = restricted("editor@example.test", "STAFF_VIEW,STAFF_EDIT,STAFF_CREATE");
        var target = restricted("peer@example.test", "");
        String endpoint = STAFF + "/" + target;
        mvc.perform(patch(endpoint).with(mockUser(editor, ADMIN)).contentType(APPLICATION_JSON)
                        .content(EDIT.replace("}", ",\"email\":\"x@example.test\",\"password\":\"unwanted\"}")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.firstname").value("Demba"))
                .andExpect(jsonPath("$.revision").value(1))
                .andExpect(jsonPath("$.email").value("peer@example.test"));
        mvc.perform(patch(endpoint).with(mockUser(editor, ADMIN)).contentType(APPLICATION_JSON)
                .content(EDIT.replace("\"revision\":0", "\"revision\":1").replace("[]", "[\"STAFF_VIEW\"]"))).andExpect(status().isForbidden());
        mvc.perform(post(STAFF).with(mockUser(editor, ADMIN)).contentType(APPLICATION_JSON)
                .content(INVITE.replace("[\"CATALOGUE_VIEW\",\"CATALOGUE_EDIT\"]", "[]"))).andExpect(status().isForbidden());
        var edited = users.findById(target).orElseThrow();
        assertThat(edited.getPassword()).isNull();
        assertThat(edited.getPasswordVersion()).isZero();
    }

    @Test
    void permissionChangesAndDisableRevokeSessionsAndActionLinksAndAuditOnlyNecessaryData() throws Exception {
        var actor = account("admin@example.test", ADMIN);
        var target = account("peer@example.test", ADMIN);
        String endpoint = STAFF + "/" + target;
        var first = sessions.createRefreshToken(target, 0);
        String bearer = "Bearer " + jwt.issueToken(target, "peer@example.test", List.of(ADMIN), 0, first.session().getSessionId());
        mvc.perform(get(STAFF).header("Authorization", bearer)).andExpect(status().isOk());
        tokens.issue(users.findById(target).orElseThrow(), UserTokenPurpose.PASSWORD_RESET, Duration.ofHours(1));
        mvc.perform(patch(endpoint).with(mockUser(actor, ADMIN)).contentType(APPLICATION_JSON).content(INVITE))
                .andExpect(status().isOk()).andExpect(jsonPath("$.fullAccess").value(false));
        mvc.perform(get(STAFF).header("Authorization", bearer)).andExpect(status().isUnauthorized());
        assertThat(sessions.findByToken(first.token())).isEmpty();
        assertThat(tokens.openAddress(target, UserTokenPurpose.PASSWORD_RESET)).isEmpty();
        assertThat(users.findById(target).orElseThrow().getPasswordVersion()).isEqualTo(1);
        var row = db.queryForMap("select * from staff_audit");
        assertThat(row).containsEntry("actor_id", actor).containsEntry("target_id", target)
                .containsEntry("before_permissions", "FULL").containsEntry("after_permissions", "CATALOGUE_VIEW,CATALOGUE_EDIT");
        assertThat(row.get("changed_at")).isNotNull();
        assertThat(row.toString()).doesNotContain("@", "Awa", "Sow", first.token());
        var second = sessions.createRefreshToken(target, 1);
        String restricted = "Bearer " + jwt.issueToken(target, "peer@example.test", List.of(ADMIN), 1, second.session().getSessionId());
        mvc.perform(get(STAFF).header("Authorization", restricted)).andExpect(status().isForbidden());
        mvc.perform(put(endpoint + "/status").with(mockUser(actor, ADMIN)).contentType(APPLICATION_JSON)
                .content("{\"revision\":1,\"enabled\":false}")).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("DISABLED"));
        mvc.perform(get(STAFF).header("Authorization", restricted)).andExpect(status().isUnauthorized());
        assertThat(sessions.findByToken(second.token())).isEmpty();
        assertThat(users.findById(target).orElseThrow().getPasswordVersion()).isEqualTo(2);
        mvc.perform(put(endpoint + "/status").with(mockUser(actor, ADMIN)).contentType(APPLICATION_JSON)
                .content("{\"revision\":2,\"enabled\":true}")).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ACTIVE"));
        assertThat(db.queryForList("select action from staff_audit order by id", String.class))
                .containsExactly("EDIT", "DISABLE", "ENABLE");
    }

    @Test
    void simultaneousDemotionAndDeactivationMustLeaveAnActiveFullAdministrator() throws Exception {
        int a = account("first@example.test", ADMIN);
        int b = account("second@example.test", ADMIN);
        mvc.perform(put(STAFF + "/" + a + "/status").with(mockUser(a, ADMIN)).contentType(APPLICATION_JSON)
                .content("{\"revision\":0,\"enabled\":false}")).andExpect(status().isForbidden());
        var barrier = new CyclicBarrier(2);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var disable = pool.submit(() -> {
                barrier.await(5, TimeUnit.SECONDS);
                return mvc.perform(put(STAFF + "/" + b + "/status").with(mockUser(a, ADMIN))
                        .contentType(APPLICATION_JSON).content("{\"revision\":0,\"enabled\":false}")).andReturn().getResponse().getStatus();
            });
            var demote = pool.submit(() -> {
                barrier.await(5, TimeUnit.SECONDS);
                return mvc.perform(patch(STAFF + "/" + a).with(mockUser(b, ADMIN))
                        .contentType(APPLICATION_JSON).content(EDIT)).andReturn().getResponse().getStatus();
            });
            assertThat(List.of(disable.get(15, TimeUnit.SECONDS), demote.get(15, TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(200, 403);
        }
        assertThat(db.queryForObject("select count(*) from users where not staff_disabled and staff_permissions is null",
                Integer.class)).isEqualTo(1);
        assertThat(db.queryForObject("select count(*) from staff_audit", Integer.class)).isEqualTo(1);
    }
}

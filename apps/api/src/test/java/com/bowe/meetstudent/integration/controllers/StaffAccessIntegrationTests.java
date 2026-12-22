package com.bowe.meetstudent.integration.controllers;

import com.bowe.meetstudent.entities.Media;
import com.bowe.meetstudent.entities.enums.MediaCategory;
import com.bowe.meetstudent.repositories.MediaRepository;
import com.bowe.meetstudent.support.CapturingMailConfig;
import org.springframework.context.annotation.Import;
import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.repositories.RoleRepository;
import com.bowe.meetstudent.repositories.UserRepository;
import com.bowe.meetstudent.support.ResetStateExtension;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static com.bowe.meetstudent.TestDataUtil.mockUser;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@Import(CapturingMailConfig.class)
@AutoConfigureMockMvc
@ActiveProfiles("test")
@ExtendWith(ResetStateExtension.class)
class StaffAccessIntegrationTests {
    @Autowired MockMvc mvc;
    @Autowired UserRepository users;
    @Autowired RoleRepository roles;
    @Autowired PasswordEncoder encoder;

    @Autowired com.bowe.meetstudent.security.JwtToPrincipalConverter converter;
    @Autowired com.bowe.meetstudent.security.JwtDecoder decoder;

    @Test
    void aRevokedSessionCannotInheritAPromotionDuringAuthentication() throws Exception {
        var user = staff("CATALOGUE_VIEW");
        var token = decoder.decodedJWT(login(200).substring("Bearer ".length()));
        user.setStaffPermissions(null);
        user.setPasswordVersion(user.getPasswordVersion() + 1);
        users.save(user);
        org.junit.jupiter.api.Assertions.assertThrows(org.springframework.security.authentication.BadCredentialsException.class,
                () -> converter.convert(token));
    }

    @Test
    void forumDeletionDoesNotAuthorizeRatingDeletion() throws Exception {
        staff("MODERATION_VIEW,MODERATION_DELETE");
        String bearer = login(200);
        for (String type : new String[]{"school", "course", "program"}) {
            mvc.perform(delete("/api/v1/" + type + "-rates/97").header("Authorization", bearer))
                    .andExpect(status().isForbidden());
        }
    }

    @Autowired MediaRepository media;

    @Test
    void moderationOnlyAppliesToDocuments() throws Exception {
        staff("MODERATION_VIEW,MODERATION_EDIT");
        String bearer = login(200);
        var logo = media.save(Media.builder().category(MediaCategory.SCHOOL_LOGO)
                .storageKey("example-logo.png").visibility(MediaCategory.SCHOOL_LOGO.getVisibility()).build());
        mvc.perform(patch("/api/v1/media/" + logo.getId() + "/verification").header("Authorization", bearer)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"VERIFIED\"}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void staffWritesRecheckTheSessionAfterTheRowLock() throws Exception {
        var user = staff(null);
        var before = mockUser(user.getId(), "ROLE_ADMIN");
        user.setPasswordVersion(1);
        users.save(user);
        mvc.perform(post("/api/v1/users/" + user.getId() + "/email-change").with(before)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"newEmail\":\"later@example.test\",\"currentPassword\":\"Agent-test-123\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(put("/api/v1/admin/profile/password").with(before).contentType(MediaType.APPLICATION_JSON)
                .content("{\"currentPassword\":\"Agent-test-123\",\"newPassword\":\"New-test-123\",\"confirmPassword\":\"New-test-123\"}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void orphanedActionsAreNotGranted() throws Exception {
        staff("MESSAGES_DELETE");
        mvc.perform(delete("/api/v1/admin/messages/1").header("Authorization", login(200)))
                .andExpect(status().isForbidden());
    }

    @Test
    void legacyAdminReceivesCanonicalRoleWithoutRenamingIt() throws Exception {
        var legacy = role("ADMIN");
        var user = staff(null);
        user.setRole(legacy);
        users.save(user);
        mvc.perform(get("/api/v1/users/email").param("email", user.getEmail()).header("Authorization", login(200)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.role.name").value("ROLE_ADMIN"));
        org.junit.jupiter.api.Assertions.assertEquals("ADMIN", roles.findById(legacy.getId()).orElseThrow().getName());
    }

    private Role role(String name) {
        return roles.findByName(name).orElseGet(() -> roles.save(Role.builder().name(name).build()));
    }

    @Test
    void publicUsersCannotBePromotedByLegacyRoutes() throws Exception {
        var admin = role("ROLE_ADMIN");
        var student = users.save(UserEntity.builder().email("student@example.test")
                .role(role("ROLE_STUDENT")).build());
        mvc.perform(patch("/api/v1/users/" + student.getId() + "/role").with(mockUser(700, "ROLE_ADMIN"))
                .contentType(MediaType.APPLICATION_JSON).content("{\"roleId\":" + admin.getId() + "}"))
                .andExpect(status().isForbidden());
    }

    @Autowired com.fasterxml.jackson.databind.ObjectMapper json;

    private UserEntity staff(String permissions) {
        return users.save(UserEntity.builder().firstname("Awa").lastname("Diop")
                .email("agent@example.test").role(role("ROLE_ADMIN")).staffPermissions(permissions)
                .password(encoder.encode("Agent-test-123")).build());
    }

    private String login(int expected) throws Exception {
        String body = mvc.perform(post("/api/v1/auth").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"agent@example.test\",\"password\":\"Agent-test-123\"}"))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return expected == 200 ? "Bearer " + json.readTree(body).get("accessToken").asText() : null;
    }

    @Test
    void catalogueEditorHasNoOtherAdminPrivileges() throws Exception {
        var user = staff("CATALOGUE_VIEW,CATALOGUE_EDIT");
        String bearer = login(200);
        mvc.perform(get("/api/v1/users/email").param("email", user.getEmail()).header("Authorization", bearer))
                .andExpect(status().isOk()).andExpect(jsonPath("$.staffPermissions.length()").value(2));
        for (String path : new String[]{"/admin/messages", "/admin/experts", "/admin/forum/reports",
                "/admin/media/report", "/admin/media/maintenance", "/media", "/media/777", "/users",
                "/users/email?email=other@example.test", "/users/id/700", "/roles", "/admin/staff"}) {
            mvc.perform(get("/api/v1" + path).header("Authorization", bearer)).andExpect(status().isForbidden());
        }
        for (String path : new String[]{"/schools", "/admin/mail/test", "/admin/staff",
                "/admin/messages/7/resend", "/admin/experts/7/approve", "/admin/forum/threads/7/lock"}) {
            mvc.perform(post("/api/v1" + path).header("Authorization", bearer))
                    .andExpect(status().isForbidden());
        }
        mvc.perform(patch("/api/v1/site-settings").header("Authorization", bearer)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/v1/schools/77").header("Authorization", bearer)).andExpect(status().isForbidden());
        mvc.perform(patch("/api/v1/schools/77").header("Authorization", bearer)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Example\"}"))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/admin/profile").header("Authorization", bearer)).andExpect(status().isOk());
    }

    @Test
    void disabledOrInvitedStaffCannotLogin() throws Exception {
        var user = staff(null);
        user.setStaffDisabled(true);
        users.save(user);
        login(401);
        user.setStaffDisabled(false);
        user.setStaffInvitation(com.bowe.meetstudent.entities.enums.StaffInvitationState.PENDING);
        users.save(user);
        login(401);
    }

    @Test
    void restrictedActionsDoNotImplyOtherActions() throws Exception {
        staff("MESSAGES_VIEW,EXPERTS_VIEW,MODERATION_VIEW,SETTINGS_VIEW");
        String bearer = login(200);
        for (String path : new String[]{"/admin/messages", "/admin/experts", "/admin/forum/reports", "/media"}) {
            mvc.perform(get("/api/v1" + path).header("Authorization", bearer)).andExpect(status().isOk());
        }
        mvc.perform(delete("/api/v1/admin/messages/1").header("Authorization", bearer))
                .andExpect(status().isForbidden());
        mvc.perform(patch("/api/v1/media/1/verification").header("Authorization", bearer))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/experts/1/reject").header("Authorization", bearer))
                .andExpect(status().isForbidden());
    }
}

package com.bowe.meetstudent.integration.controllers;

import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.repositories.RoleRepository;
import com.bowe.meetstudent.services.UserService;
import com.bowe.meetstudent.support.ResetStateExtension;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.util.Map;

import static com.bowe.meetstudent.TestDataUtil.mockUser;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@ExtendWith(ResetStateExtension.class)
class AdminProfileIntegrationTests {
    private static final String PATH = "/api/v1/admin/profile";
    private static final String OLD = "Old-passphrase-49";
    private static final String NEW = "New-passphrase-93";
    @Autowired MockMvc mvc;
    @Autowired UserService users;
    @Autowired RoleRepository roles;
    @Autowired PasswordEncoder encoder;
    @Autowired ObjectMapper json;

    private int staff(String email) {
        Role role = roles.findByName("ROLE_ADMIN").orElseGet(() -> roles.save(Role.builder().name("ROLE_ADMIN").build()));
        return users.saveUser(UserEntity.builder().firstname("Awa").lastname("Diop").email(email)
                .password(OLD).role(role).emailVerified(true).build(), encoder).getId();
    }

    private JsonNode login(String email, String password, int statusCode) throws Exception {
        var body = mvc.perform(post("/api/v1/auth").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("username", email, "password", password))))
                .andExpect(status().is(statusCode)).andReturn().getResponse().getContentAsString();
        return statusCode == 200 ? json.readTree(body) : null;
    }

    @Test
    void ownerOnlyAndNoMassAssignmentOrLegacyCrossStaffPasswordWrite() throws Exception {
        int id = staff("owner@example.org");
        int other = staff("other@example.org");
        mvc.perform(get(PATH).with(mockUser(id, "ROLE_STUDENT"))).andExpect(status().isForbidden());
        mvc.perform(patch(PATH).with(mockUser(id, "ROLE_ADMIN")).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("id", other, "firstname","Fatou","lastname","Fall",
                        "email","attacker@example.org","role","ROLE_STUDENT","permissions","ALL"))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(id))
                .andExpect(jsonPath("$.email").value("owner@example.org"))
                .andExpect(jsonPath("$.password").doesNotExist()).andExpect(jsonPath("$.role").doesNotExist());
        mvc.perform(get(PATH).with(mockUser(id, "ROLE_ADMIN"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.firstname").value("Fatou")).andExpect(jsonPath("$.lastname").value("Fall"));
        mvc.perform(patch("/api/v1/users/" + other).with(mockUser(id, "ROLE_ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"password\":\"" + NEW + "\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(get(PATH).with(mockUser(other, "ROLE_ADMIN"))).andExpect(jsonPath("$.firstname").value("Awa"));
        login("other@example.org", OLD, 200);
    }

    @Test
    void reauthenticatesAndInvalidatesEverySessionOnPasswordChange() throws Exception {
        String email = "profile@example.org";
        int id = staff(email);
        var first = login(email, OLD, 200);
        for (var method : java.util.List.of(put("/api/v1/users/" + id),
                patch("/api/v1/users/" + id))) {
            mvc.perform(method.header("Authorization", "Bearer " + first.get("accessToken").asText())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(json.writeValueAsString(Map.of("currentPassword", OLD, "password", NEW))))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.password").exists());
        }
        var other = login(email, OLD, 200);
        var bearer = "Bearer " + first.path("accessToken").asText();
        for (String[] values : new String[][]{{"wrong", NEW, NEW}, {OLD, NEW, OLD}, {OLD, OLD, OLD},
                {OLD, "short", "short"}, {OLD, "é".repeat(37), "é".repeat(37)}}) {
            mvc.perform(put(PATH + "/password").header("Authorization", bearer).contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsString(Map.of("currentPassword", values[0], "newPassword", values[1],
                                    "confirmPassword", values[2]))))
                    .andExpect(status().isBadRequest()).andExpect(content().string(not(containsString(NEW))))
                    .andExpect(content().string(not(containsString(OLD))));
        }
        mvc.perform(put(PATH + "/password").header("Authorization", bearer).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("currentPassword", OLD, "newPassword", NEW, "confirmPassword", NEW))))
                .andExpect(status().isNoContent());
        for (var session : java.util.List.of(first, other)) {
            mvc.perform(get(PATH).header("Authorization", "Bearer " + session.get("accessToken").asText()))
                    .andExpect(status().isUnauthorized());
            mvc.perform(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsString(Map.of("refreshToken", session.get("refreshToken").asText()))))
                    .andExpect(status().isUnauthorized());
        }
        login(email, OLD, 401);
        login(email, NEW, 200);
    }
}

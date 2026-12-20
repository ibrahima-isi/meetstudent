package com.bowe.meetstudent.integration.controllers;

import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.repositories.RoleRepository;
import com.bowe.meetstudent.repositories.UserRepository;
import com.bowe.meetstudent.services.OidcClient;
import com.bowe.meetstudent.support.ResetStateExtension;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@ExtendWith(ResetStateExtension.class)
class SocialLoginIntegrationTests {
    private static final String BASE = "/api/v1/auth/social/";
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired RoleRepository roles;
    @Autowired UserRepository users;
    @MockitoBean OidcClient oidc;

    @BeforeEach
    void configure() {
        roles.save(Role.builder().name("ROLE_STUDENT").build());
        when(oidc.providers()).thenReturn(List.of("google", "microsoft"));
        when(oidc.authorizationUrl(anyString(), anyString(), anyString(), anyString(), anyString(), anyBoolean()))
                .thenReturn("https://example.org/authorization");
        when(oidc.exchange(anyString(), anyString(), anyString(), anyString(), anyString(), anyBoolean(), any()))
                .thenAnswer(invocation -> new OidcClient.Identity("https://issuer.test", invocation.getArgument(2), "ana@example.org"));
    }

    private JsonNode send(String path, Object body, String token, int expected) throws Exception {
        var request = post(BASE + path).contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        if (token != null) request.header("Authorization", "Bearer " + token);
        var response = mvc.perform(request).andExpect(status().is(expected)).andReturn().getResponse();
        return mapper.readTree(response.getContentAsByteArray());
    }

    private JsonNode redirect(String provider, String purpose, String token) throws Exception {
        return send("start", Map.of("provider", provider, "lang", "fr", "purpose", purpose), token, 200);
    }

    private Map<String, String> callback(JsonNode start, String provider, String code) {
        return Map.of("provider", provider, "code", code, "state", start.get("state").asText(),
                "verifier", start.get("verifier").asText());
    }

    @Test
    void loginIsBoundToTheBrowserAndProviderAndCannotBeReplayed() throws Exception {
        send("start", Map.of("provider", "google", "lang", "fr", "purpose", "link"), null, 401);
        var flow = redirect("google", "login", null);
        send("exchange", callback(flow, "microsoft", "first"), null, 400);
        var wrong = new java.util.HashMap<>(callback(flow, "google", "first"));
        wrong.put("verifier", "incorrect");
        send("exchange", wrong, null, 400);
        var request = callback(flow, "google", "first");
        var response = send("exchange", request, null, 200);
        assertThat(response.path("status").asText()).isEqualTo("register");
        send("exchange", request, null, 400);
        assertThat(users.count()).isZero();
    }

    @Test
    void registerSignInConfirmLinkAndConsumeFreshProofOnce() throws Exception {
        var start = redirect("google", "login", null);
        var result = send("exchange", callback(start, "google", "first"), null, 200);
        var registration = Map.of("proof", result.get("proof").asText(), "firstname", "Ana", "lastname", "Dia",
                "email", "ana@example.org", "lang", "fr", "role", "ROLE_STUDENT", "termsAccepted", true);
        var session = send("register", registration, null, 200);
        send("register", registration, null, 400);
        String bearer = session.get("accessToken").asText();
        mvc.perform(get(BASE + "methods").header("Authorization", "Bearer " + bearer))
                .andExpect(status().isOk()).andExpect(jsonPath("$.hasPassword").value(false))
                .andExpect(jsonPath("$.linked[0]").value("google"));
        var next = redirect("google", "login", null);
        var login = send("exchange", callback(next, "google", "first"), null, 200);
        assertThat(login.path("status").asText()).isEqualTo("authenticated");
        assertThat(login.path("email").asText()).isEqualTo("ana@example.org");
        var second = redirect("microsoft", "login", null);
        var link = send("exchange", callback(second, "microsoft", "second"), null, 200);
        assertThat(link.path("status").asText()).isEqualTo("link");
        var fresh = redirect("google", "reauth", bearer);
        var callback = callback(fresh, "google", "first");
        send("exchange", callback, null, 401);
        send("exchange", callback, login.get("accessToken").asText(), 403);
        var proof = send("exchange", callback, bearer, 200);
        var confirm = Map.of("proof", link.get("proof").asText(), "currentPassword", proof.get("proof").asText());
        send("link", confirm, login.get("accessToken").asText(), 400);
        send("link", confirm, bearer, 204);
        send("link", confirm, bearer, 400);
        assertThat(users.count()).isOne();
    }
}

package com.bowe.meetstudent.integration.controllers;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class SocialProvidersIntegrationTests {
    @Autowired MockMvc mvc;

    @Test
    void disabledProvidersAreAbsentAndMethodsArePrivate() throws Exception {
        mvc.perform(get("/api/v1/auth/social/providers"))
                .andExpect(status().isOk()).andExpect(content().json("[]"));
        mvc.perform(get("/api/v1/auth/social/methods")).andExpect(status().isUnauthorized());
    }
}

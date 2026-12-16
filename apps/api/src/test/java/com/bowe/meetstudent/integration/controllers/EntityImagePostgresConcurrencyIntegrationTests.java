package com.bowe.meetstudent.integration.controllers;

import com.bowe.meetstudent.TestDataUtil;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;

@EnabledIfEnvironmentVariable(named = "MIGRATION_PG_URL", matches = ".+")
@SpringBootTest(properties = {"spring.flyway.enabled=true", "spring.jpa.hibernate.ddl-auto=validate",
        "spring.flyway.locations=filesystem:src/main/resources/db/migration"})
@ActiveProfiles("test")
@AutoConfigureMockMvc
@DirtiesContext
class EntityImagePostgresConcurrencyIntegrationTests {

    @DynamicPropertySource
    static void disposableDatabase(DynamicPropertyRegistry properties) {
        var url = System.getenv("MIGRATION_PG_URL");
        ExpertApprovalMigrationPostgresIntegrationTests.requireThrowawayDatabase(url);
        var user = System.getenv().getOrDefault("MIGRATION_PG_USER", "postgres");
        var password = System.getenv().getOrDefault("MIGRATION_PG_PASSWORD", "postgres");
        Flyway.configure().dataSource(url, user, password).cleanDisabled(false).load().clean();
        properties.add("spring.datasource.url", () -> url);
        properties.add("spring.datasource.username", () -> user);
        properties.add("spring.datasource.password", () -> password);
    }

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;

    @Test
    void simultaneousLogoAttachmentsYieldOneSuccessAndOneExplicitConflict() throws Exception {
        int logo = jdbc.queryForObject("""
                insert into media(storage_key, category, visibility)
                values ('logo.png', 'SCHOOL_LOGO', 'PUBLIC') returning id
                """, Integer.class);
        var schools = jdbc.queryForList("insert into schools(name) values ('One'), ('Two') returning id", Integer.class);

        try (var pool = Executors.newFixedThreadPool(2);
             var lock = jdbc.getDataSource().getConnection(); var statement = lock.createStatement()) {
            lock.setAutoCommit(false);
            // Reads remain possible. Release both UPDATEs only after both requests passed validation.
            statement.execute("lock table schools in share mode");
            var first = pool.submit(() -> attach(schools.get(0), logo));
            var second = pool.submit(() -> attach(schools.get(1), logo));
            try {
                await().atMost(15, TimeUnit.SECONDS).until(() -> jdbc.queryForObject("""
                        select count(*) from pg_locks where relation = 'schools'::regclass
                            and mode = 'RowExclusiveLock' and not granted
                        """, Integer.class) == 2);
            } finally {
                lock.rollback();
            }

            var responses = List.of(first.get(15, TimeUnit.SECONDS), second.get(15, TimeUnit.SECONDS));
            assertThat(responses).extracting(MockHttpServletResponse::getStatus).containsExactlyInAnyOrder(200, 409);
            int winner = responses.get(0).getStatus() == 200 ? 0 : 1;
            var conflict = json.readTree(responses.get(1 - winner).getContentAsString());
            assertThat(conflict.path("status").asInt()).isEqualTo(409);
            assertThat(conflict.path("path").asText()).isEqualTo("/api/v1/schools/" + schools.get(1 - winner));
            assertThat(conflict.path("message").asText()).isEqualTo("This image is already attached to another entity");
            assertThat(jdbc.queryForList("select id from schools where logo_media_id = ?", Integer.class, logo))
                    .containsExactly(schools.get(winner));
        }
    }

    private MockHttpServletResponse attach(int school, int logo) throws Exception {
        return mvc.perform(patch("/api/v1/schools/{id}", school).with(TestDataUtil.mockUser("ROLE_ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"logoMediaId\":" + logo + "}"))
                .andReturn().getResponse();
    }
}

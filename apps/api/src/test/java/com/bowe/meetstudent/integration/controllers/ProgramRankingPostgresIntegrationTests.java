package com.bowe.meetstudent.integration.controllers;

import com.bowe.meetstudent.TestDataUtil;
import com.bowe.meetstudent.dto.ProgramDTO;
import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.mappers.implementations.ProgramMapper;
import com.bowe.meetstudent.services.RoleService;
import com.bowe.meetstudent.services.ProgramService;
import com.bowe.meetstudent.services.UserService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The programmes ranking behind the web "Rankings" page: {@code GET /programs?sortRate=most} paged by ten.
 * Runs on H2 in the full suite and on migrated PostgreSQL with datasource overrides.
 */
@SpringBootTest
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_EACH_TEST_METHOD)
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ProgramRankingPostgresIntegrationTests {
    private static final int PAGE_SIZE = 3;

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired RoleService roles;
    @Autowired UserService users;
    @Autowired PasswordEncoder encoder;
    @Autowired ProgramService programs;
    @Autowired ProgramMapper programMapper;

    @Test
    void programRankingPagesByReviewCountThenAverageThenNameAndIdWithUnratedLast() throws Exception {
        var role = roles.findRoleByName("ROLE_EXPERT").orElseGet(() -> roles.createRole(Role.builder().name("ROLE_EXPERT").build()));
        var first = expert(role);
        var second = expert(role);
        var before = fetch(0, 1).get("totalElements").asInt();

        var unratedB = program("Rk Nope B");
        var zulu = program("Rk Zulu");
        var alphaOne = program("Rk Alpha");
        var alphaTwo = program("Rk Alpha");
        var mid = program("Rk Mid");
        var top = program("Rk Top");
        var popular = program("Rk Popular");
        var unratedA = program("Rk Nope A");
        rate(zulu, first, 4.0);
        rate(zulu, second, 4.0);
        rate(alphaOne, first, 4.0);
        rate(alphaTwo, first, 4.0);
        // Mid and Zulu tie on both count and average, then sort by name.
        rate(mid, first, 5.0);
        rate(mid, second, 3.0);
        rate(top, first, 5.0);
        for (int i = 0; i < 40; i++) {
            rate(popular, expert(role), 4.0);
        }

        var expectedRated = List.of(popular, mid, zulu, top, alphaOne, alphaTwo);
        var expectedUnrated = List.of(unratedA, unratedB);
        var ours = new ArrayList<>(expectedRated);
        ours.addAll(expectedUnrated);

        var total = before + ours.size();
        var walked = new ArrayList<Integer>();
        var counts = new ArrayList<Integer>();
        var averages = new ArrayList<Double>();
        var pages = 0;
        JsonNode page;
        do {
            page = fetch(pages, PAGE_SIZE);
            assertThat(page.get("totalElements").asInt()).as("totalElements on page %d", pages).isEqualTo(total);
            assertThat(page.get("number").asInt()).isEqualTo(pages);
            assertThat(page.get("size").asInt()).isEqualTo(PAGE_SIZE);
            var expectedOnPage = Math.min(PAGE_SIZE, total - pages * PAGE_SIZE);
            assertThat(page.get("content").size()).as("size of page %d", pages).isEqualTo(expectedOnPage);
            page.get("content").forEach(node -> {
                walked.add(node.get("id").asInt());
                counts.add(node.path("reviewCount").asInt(-1));
                averages.add(node.get("averageRate").isNull() ? null : node.get("averageRate").asDouble());
            });
            pages++;
        } while (!page.get("last").asBoolean());

        assertThat(pages).isEqualTo((total + PAGE_SIZE - 1) / PAGE_SIZE);
        assertThat(pages).as("at least pages 0, 1 and 2 exist").isGreaterThanOrEqualTo(3);
        assertThat(walked).as("no program repeated or skipped across pages").doesNotHaveDuplicates().hasSize(total);

        assertThat(walked.stream().filter(expectedRated::contains).toList()).isEqualTo(expectedRated);
        assertThat(walked.stream().filter(expectedUnrated::contains).toList()).isEqualTo(expectedUnrated);

        assertThat(counts).isSortedAccordingTo(java.util.Comparator.reverseOrder());
        assertThat(counts.get(walked.indexOf(popular))).isEqualTo(40);
        assertThat(averages.get(walked.indexOf(popular))).isEqualTo(4.0);
        assertThat(counts.get(walked.indexOf(top))).isEqualTo(1);
        assertThat(averages.get(walked.indexOf(top))).isEqualTo(5.0);
        assertThat(counts.get(walked.indexOf(unratedA))).isZero();
        var firstUnrated = averages.indexOf(null);
        assertThat(averages.subList(firstUnrated, averages.size())).containsOnlyNulls();
    }

    private JsonNode fetch(int page, int size) throws Exception {
        var body = mvc.perform(get("/api/v1/programs?sortRate=most&page=" + page + "&size=" + size))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return json.readTree(body);
    }

    private int expert(Role role) {
        return users.saveUser(UserEntity.builder().firstname("Rank").lastname("Expert")
                .email(UUID.randomUUID() + "@example.com").password("password").role(role)
                .expertStatus(com.bowe.meetstudent.entities.enums.ExpertStatus.APPROVED).build(), encoder).getId();
    }

    /** Codes are unique and capped at 5 characters; a per-run stem keeps the test repeatable on a persistent database. */
    private final String runStem = "R" + UUID.randomUUID().toString().substring(0, 3);
    private int created;

    private int program(String name) {
        ProgramDTO dto = TestDataUtil.createProgramDto();
        dto.setName(name);
        dto.setCode(runStem + (++created));
        return programs.save(programMapper.toEntity(dto)).getId();
    }

    private void rate(int programId, int userId, double note) throws Exception {
        mvc.perform(post("/api/v1/program-rates").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"note\": " + note + ", \"programId\": " + programId + ", \"userId\": " + userId + "}")
                        .with(TestDataUtil.mockUser(userId, "ROLE_EXPERT")))
                .andExpect(status().isCreated());
    }
}

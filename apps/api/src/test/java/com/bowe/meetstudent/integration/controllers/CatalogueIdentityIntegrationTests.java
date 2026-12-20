package com.bowe.meetstudent.integration.controllers;

import com.bowe.meetstudent.TestDataUtil;
import com.bowe.meetstudent.support.ResetStateExtension;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpMethod;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@ExtendWith(ResetStateExtension.class)
@AutoConfigureMockMvc
@ActiveProfiles("test")
class CatalogueIdentityIntegrationTests {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper mapper;

    @ParameterizedTest
    @ValueSource(strings = {"schools", "programs", "courses", "accreditations", "tags"})
    void createAlwaysAssignsANewIdAndLeavesTheOriginalIntact(String resource) throws Exception {
        int original = createId(resource, "Original");
        int created = create(resource, """
                {"id":%d,"name":"New"}
                """.formatted(original)).get("id").asInt();

        assertNotEquals(original, created);
        assertName(resource, original, "Original");
        assertName(resource, created, "New");
    }

    @ParameterizedTest
    @CsvSource({
            "PUT, schools", "PATCH, schools",
            "PUT, programs", "PATCH, programs",
            "PUT, courses", "PATCH, courses",
            "PUT, accreditations", "PATCH, accreditations"
    })
    void updateAlwaysTargetsThePathId(String method, String resource) throws Exception {
        int target = createId(resource, "Target");
        int other = createId(resource, "Other");

        mockMvc.perform(request(HttpMethod.valueOf(method), "/api/v1/" + resource + "/{id}", target)
                        .with(TestDataUtil.mockUser("ROLE_ADMIN"))
                        .contentType(APPLICATION_JSON).content("""
                                {"id":%d,"name":"Updated"}
                                """.formatted(other)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(target));

        assertName(resource, target, "Updated");
        assertName(resource, other, "Other");
    }

    @ParameterizedTest
    @ValueSource(strings = {"schools", "programs"})
    void cascadeCreatesNewChildrenAndKeepsExistingReferences(String resource) throws Exception {
        int tag = createId("tags", "Existing tag");
        int school = createId("schools", "Existing school");
        int program = createId("programs", "Existing program");
        int course = createId("courses", "Existing course");
        String programBody = """
                {"id":%d,"name":"New program","schoolId":%d,
                 "courses":[{"id":%d,"name":"New course","durationHours":45,"semester":3}]}
                """.formatted(program, school, course);

        JsonNode created;
        if (resource.equals("schools")) {
            var tree = create(resource, """
                    {"name":"New school","tags":[{"id":%d}],"programs":[%s]}
                    """.formatted(tag, programBody));
            assertEquals(tag, tree.at("/tags/0/id").asInt());
            created = tree.at("/programs/0");
            assertEquals(tree.get("id"), created.get("schoolId"));
        } else {
            created = create(resource, programBody);
            assertEquals(school, created.get("schoolId").asInt());
        }

        int programId = created.get("id").asInt();
        int courseId = created.at("/courses/0/id").asInt();
        assertNotEquals(program, programId);
        assertNotEquals(course, courseId);
        assertEquals(programId, created.at("/courses/0/programId").asInt());
        assertEquals(45, created.at("/courses/0/durationHours").asInt());
        assertEquals(3, created.at("/courses/0/semester").asInt());
        assertName("programs", programId, "New program");
        assertName("courses", courseId, "New course");
        assertName("programs", program, "Existing program");
        assertName("courses", course, "Existing course");
    }

    private int createId(String resource, String name) throws Exception {
        return create(resource, """
                {"name":"%s"}
                """.formatted(name)).get("id").asInt();
    }

    private JsonNode create(String resource, String json) throws Exception {
        if (resource.equals("courses")) {
            int school = createId("schools", "Course school");
            int program = create("programs", """
                    {"name":"Course program","schoolId":%d}
                    """.formatted(school)).get("id").asInt();
            json = ((ObjectNode) mapper.readTree(json))
                    .put("programId", program).put("durationHours", 30).put("semester", 1).toString();
        }
        var response = mockMvc.perform(post("/api/v1/" + resource)
                        .with(TestDataUtil.mockUser("ROLE_ADMIN"))
                        .contentType(APPLICATION_JSON).content(json))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").isNumber())
                .andReturn().getResponse();
        return mapper.readTree(response.getContentAsByteArray());
    }

    private void assertName(String resource, int id, String name) throws Exception {
        mockMvc.perform(get("/api/v1/" + resource + "/{id}", id)
                        .with(TestDataUtil.mockUser("ROLE_ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value(name));
    }
}

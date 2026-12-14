package com.bowe.meetstudent.integration.controllers;

import com.bowe.meetstudent.TestDataUtil;
import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.entities.enums.ExpertStatus;
import com.bowe.meetstudent.services.RoleService;
import com.bowe.meetstudent.services.UserService;
import com.bowe.meetstudent.support.ResetStateExtension;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@ExtendWith(ResetStateExtension.class)
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ErrorMappingIntegrationTests {

    @Autowired private MockMvc mockMvc;
    @Autowired private RoleService roles;
    @Autowired private UserService users;
    @Autowired private PasswordEncoder encoder;

    @Test
    void uploadWithDisallowedExtensionIs415() throws Exception {
        mockMvc.perform(multipart("/api/v1/media")
                        .file(new MockMultipartFile("file", "virus.exe", "application/octet-stream", new byte[]{1, 2, 3}))
                        .param("category", "DIPLOMA")
                        .with(TestDataUtil.mockUser(7, "ROLE_STUDENT")))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(jsonPath("$.status").value(415))
                .andExpect(jsonPath("$.message").value("File extension is not allowed"));
    }

    @Test
    void uploadWithMimeNotMatchingExtensionIs415() throws Exception {
        mockMvc.perform(multipart("/api/v1/media")
                        .file(new MockMultipartFile("file", "doc.pdf", "image/png", new byte[]{'%', 'P', 'D', 'F', 1, 2}))
                        .param("category", "DIPLOMA")
                        .with(TestDataUtil.mockUser(7, "ROLE_STUDENT")))
                .andExpect(status().isUnsupportedMediaType());
    }

    @Test
    void uploadWithContentNotMatchingDeclaredTypeIs415() throws Exception {
        mockMvc.perform(multipart("/api/v1/media")
                        .file(new MockMultipartFile("file", "doc.pdf", "application/pdf", "not a pdf".getBytes()))
                        .param("category", "DIPLOMA")
                        .with(TestDataUtil.mockUser(7, "ROLE_STUDENT")))
                .andExpect(status().isUnsupportedMediaType());
    }

    @Test
    void uploadOfEmptyFileIs400() throws Exception {
        mockMvc.perform(multipart("/api/v1/media")
                        .file(new MockMultipartFile("file", "doc.pdf", "application/pdf", new byte[0]))
                        .param("category", "DIPLOMA")
                        .with(TestDataUtil.mockUser(7, "ROLE_STUDENT")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.message").isNotEmpty());
    }

    @ParameterizedTest
    @CsvSource({"school-rates, schoolId", "program-rates, programId", "course-rates, courseId"})
    void unknownRatingTargetNamesTheInvalidField(String path, String field) throws Exception {
        var expert = users.saveUser(UserEntity.builder().email("teacher@example.org").password("password")
                .role(roles.createRole(Role.builder().name("ROLE_EXPERT").build()))
                .expertStatus(ExpertStatus.APPROVED).build(), encoder);

        mockMvc.perform(post("/api/v1/" + path)
                        .with(TestDataUtil.mockUser(expert.getId(), "ROLE_EXPERT"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"note":4,"%s":99}
                                """.formatted(field)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$." + field).isString())
                .andExpect(jsonPath("$." + field).isNotEmpty());
    }

    @Test
    void unknownRoleNameIsAFieldError() throws Exception {
        mockMvc.perform(get("/api/v1/users/role/UNKNOWN").with(TestDataUtil.mockUser("ROLE_ADMIN")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$.role").isNotEmpty());
    }

    @Test
    void unknownRoleIdIsAFieldError() throws Exception {
        var student = users.saveUser(UserEntity.builder().email("student@example.org").password("password")
                .role(roles.createRole(Role.builder().name("ROLE_STUDENT").build())).build(), encoder);
        mockMvc.perform(patch("/api/v1/users/{id}/role", student.getId())
                        .with(TestDataUtil.mockUser(99, "ROLE_ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"roleId":99}
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$.roleId").isNotEmpty());
    }

    @ParameterizedTest
    @CsvSource({
            "GET, users/id/99", "GET, users/email/nobody@example.org", "GET, roles/99",
            "GET, tags/99", "GET, tags/name/missing", "DELETE, tags/99",
            "GET, accreditations/99", "PUT, accreditations/99", "PATCH, accreditations/99", "DELETE, accreditations/99",
            "GET, schools/99", "DELETE, schools/99",
            "GET, programs/99", "DELETE, programs/99", "GET, programs/99/accreditations/99",
            "GET, courses/99", "DELETE, courses/99", "GET, courses/99/accreditations/99",
            "GET, school-rates/99", "GET, school-rates/school/99",
            "GET, program-rates/99", "GET, program-rates/program/99",
            "GET, course-rates/99", "GET, course-rates/course/99"
    })
    void missingResourceReturnsStandardError(String method, String resource) throws Exception {
        String path = "/api/v1/" + resource;
        var request = request(HttpMethod.valueOf(method), path).with(TestDataUtil.mockUser("ROLE_ADMIN"));
        if (method.equals("PUT") || method.equals("PATCH")) {
            request.contentType(MediaType.APPLICATION_JSON).content("""
                    {"name":"Missing","code":"MISS"}
                    """);
        }

        mockMvc.perform(request)
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.length()").value(5))
                .andExpect(jsonPath("$.timestamp").isNotEmpty())
                .andExpect(jsonPath("$.status").value(404))
                .andExpect(jsonPath("$.error").value("Not Found"))
                .andExpect(jsonPath("$.message").isString())
                .andExpect(jsonPath("$.message").isNotEmpty())
                .andExpect(jsonPath("$.path").value(path));
    }

    @Test
    void unknownRouteIs404() throws Exception {
        mockMvc.perform(get("/api/v1/does-not-exist").with(TestDataUtil.mockUser("ROLE_STUDENT")))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.status").value(404));
    }

    private MockMultipartFile pdf() {
        return new MockMultipartFile("file", "d.pdf", "application/pdf",
                new byte[]{'%', 'P', 'D', 'F', '-', '1', '.', '4', '\n', ' '});
    }

    @Test
    void invalidCategoryIs400NamingAllowedValues() throws Exception {
        mockMvc.perform(multipart("/api/v1/media").file(pdf()).param("category", "NOPE")
                        .with(TestDataUtil.mockUser(7, "ROLE_STUDENT")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("DIPLOMA")))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("SCHOOL_LOGO")));
    }

    @Test
    void missingFilePartIs400() throws Exception {
        mockMvc.perform(multipart("/api/v1/media").param("category", "DIPLOMA")
                        .with(TestDataUtil.mockUser(7, "ROLE_STUDENT")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("file")));
    }

    @Test
    void missingCategoryIs400() throws Exception {
        mockMvc.perform(multipart("/api/v1/media").file(pdf())
                        .with(TestDataUtil.mockUser(7, "ROLE_STUDENT")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("category")));
    }

    @Test
    void jsonBodyOnUploadIs415() throws Exception {
        mockMvc.perform(post("/api/v1/media?category=DIPLOMA").contentType(MediaType.APPLICATION_JSON)
                        .content("{}").with(TestDataUtil.mockUser(7, "ROLE_STUDENT")))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(jsonPath("$.status").value(415));
    }

    @Test
    void nonNumericSchoolIdIs400() throws Exception {
        mockMvc.perform(get("/api/v1/schools/abc"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("id")));
    }

    @Test
    void malformedJsonIs400() throws Exception {
        mockMvc.perform(post("/api/v1/schools").contentType(MediaType.APPLICATION_JSON)
                        .content("{not json").with(TestDataUtil.mockUser("ROLE_ADMIN")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));
    }

    @Test
    void emptyBodyIs400() throws Exception {
        mockMvc.perform(post("/api/v1/schools").contentType(MediaType.APPLICATION_JSON)
                        .with(TestDataUtil.mockUser("ROLE_ADMIN")))
                .andExpect(status().isBadRequest());
    }

    @Test
    void textPlainBodyIs415() throws Exception {
        mockMvc.perform(post("/api/v1/schools").contentType(MediaType.TEXT_PLAIN)
                        .content("hello").with(TestDataUtil.mockUser("ROLE_ADMIN")))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(jsonPath("$.status").value(415));
    }

    @Test
    void putOnAuthIs405() throws Exception {
        mockMvc.perform(put("/api/v1/auth"))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(jsonPath("$.status").value(405));
    }

    @Test
    void deleteOnSchoolsCollectionIs405() throws Exception {
        mockMvc.perform(delete("/api/v1/schools").with(TestDataUtil.mockUser("ROLE_ADMIN")))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(jsonPath("$.status").value(405));
    }
}

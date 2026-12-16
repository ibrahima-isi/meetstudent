package com.bowe.meetstudent.integration.controllers;

import com.bowe.meetstudent.support.ResetStateExtension;
import org.junit.jupiter.api.extension.ExtendWith;
import com.bowe.meetstudent.TestDataUtil;
import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.mappers.implementations.AccreditationMapper;
import com.bowe.meetstudent.mappers.implementations.CourseMapper;
import com.bowe.meetstudent.mappers.implementations.ProgramMapper;
import com.bowe.meetstudent.repositories.RoleRepository;
import com.bowe.meetstudent.services.AccreditationService;
import com.bowe.meetstudent.services.CourseService;
import com.bowe.meetstudent.services.ProgramService;
import com.bowe.meetstudent.services.UserService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * A successful single-resource read must answer 200, never 302: browsers/HttpClient treat
 * a non-2xx status as an error, which made login impossible.
 */
@SpringBootTest
@ExtendWith(ResetStateExtension.class)
@AutoConfigureMockMvc
@ActiveProfiles("test")
class SuccessfulReadStatusIntegrationTests {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private UserService userService;
    @Autowired private RoleRepository roleRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private ProgramService programService;
    @Autowired private ProgramMapper programMapper;
    @Autowired private CourseService courseService;
    @Autowired private CourseMapper courseMapper;
    @Autowired private AccreditationService accreditationService;
    @Autowired private AccreditationMapper accreditationMapper;

    private UserEntity student() {
        return student("own.user@example.com");
    }

    private UserEntity student(String email) {
        Role role = roleRepository.findByName("ROLE_STUDENT")
                .orElseGet(() -> roleRepository.save(Role.builder().name("ROLE_STUDENT").build()));
        return userService.saveUser(UserEntity.builder()
                .firstname("Own").lastname("User").email(email)
                .password("password123").role(role).build(), passwordEncoder);
    }

    @ParameterizedTest
    @ValueSource(strings = {"/api/v1/users/email/own.user@example.com", "/api/v1/users/email?email=own.user@example.com"})
    void anotherStudentsEmailIsForbiddenWhetherRegisteredOrNot(String url) throws Exception {
        var viewer = student("viewer@example.com");
        var beforeRegistration = deniedEmailLookup(viewer, url);
        student();
        assertEquals(beforeRegistration, deniedEmailLookup(viewer, url));
    }

    private ObjectNode deniedEmailLookup(UserEntity viewer, String url) throws Exception {
        var response = mockMvc.perform(get(url)
                        .with(TestDataUtil.mockUser(viewer.getId(), "ROLE_STUDENT")))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.timestamp").isNotEmpty())
                .andReturn().getResponse();
        var body = (ObjectNode) objectMapper.readTree(response.getContentAsByteArray());
        body.remove("timestamp");
        return body;
    }

    @ParameterizedTest
    @ValueSource(strings = {"/api/v1/users/email/own.user@example.com", "/api/v1/users/email?email=own.user@example.com"})
    void adminCanLookUpAnotherUsersEmail(String url) throws Exception {
        mockMvc.perform(get(url).with(TestDataUtil.mockUser(99, "ROLE_ADMIN")))
                .andExpect(status().isNotFound());
        var user = student();
        mockMvc.perform(get(url).with(TestDataUtil.mockUser(99, "ROLE_ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(user.getId()));
    }

    @Test
    void missingEmailIsAFieldError() throws Exception {
        mockMvc.perform(get("/api/v1/users/email").with(TestDataUtil.mockUser("ROLE_ADMIN")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.email").isNotEmpty());
    }

    @Test
    void ownerCanReadProfileWithEncodedSpecialCharacters() throws Exception {
        var user = student("awa+%#?@example.com");
        mockMvc.perform(get(java.net.URI.create("/api/v1/users/email?email=AWA%2B%25%23%3F%40example.com"))
                        .with(TestDataUtil.mockUser(user.getId(), "ROLE_STUDENT")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value(user.getEmail()));
    }

    @Test
    void getUserByEmailReturns200() throws Exception {
        UserEntity user = student();
        mockMvc.perform(get("/api/v1/users/email/" + user.getEmail())
                        .with(TestDataUtil.mockUser(user.getId(), "ROLE_STUDENT")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value(user.getEmail()));
    }

    @Test
    void getUserByIdReturns200() throws Exception {
        UserEntity user = student();
        mockMvc.perform(get("/api/v1/users/id/" + user.getId())
                        .with(TestDataUtil.mockUser(user.getId(), "ROLE_STUDENT")))
                .andExpect(status().isOk());
    }

    @Test
    void getProgramByIdReturns200() throws Exception {
        var program = programService.save(programMapper.toEntity(TestDataUtil.createProgramDto()));
        mockMvc.perform(get("/api/v1/programs/" + program.getId()))
                .andExpect(status().isOk());
    }

    @Test
    void getCourseByIdReturns200() throws Exception {
        var course = courseService.save(courseMapper.toEntity(TestDataUtil.createCourseDto()));
        mockMvc.perform(get("/api/v1/courses/" + course.getId()))
                .andExpect(status().isOk());
    }

    @Test
    void getAccreditationByIdReturns200() throws Exception {
        var acc = accreditationService.save(accreditationMapper.toEntity(TestDataUtil.createAccreditationDto()));
        mockMvc.perform(get("/api/v1/accreditations/" + acc.getId()))
                .andExpect(status().isOk());
    }

    @Test
    void getRoleByIdReturns200() throws Exception {
        Role role = roleRepository.save(Role.builder().name("ROLE_MANAGER").build());
        mockMvc.perform(get("/api/v1/roles/" + role.getId())
                        .with(TestDataUtil.mockUser("ROLE_ADMIN")))
                .andExpect(status().isOk());
    }
}

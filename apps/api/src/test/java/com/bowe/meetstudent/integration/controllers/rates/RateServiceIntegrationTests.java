package com.bowe.meetstudent.integration.controllers.rates;

import com.bowe.meetstudent.TestDataUtil;
import com.bowe.meetstudent.dto.SchoolRateDTO;
import com.bowe.meetstudent.entities.Course;
import com.bowe.meetstudent.entities.Program;
import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.entities.School;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.entities.enums.ExpertStatus;
import com.bowe.meetstudent.exceptions.FieldValidationException;
import com.bowe.meetstudent.repositories.CourseRepository;
import com.bowe.meetstudent.repositories.ProgramRepository;
import com.bowe.meetstudent.repositories.RoleRepository;
import com.bowe.meetstudent.repositories.SchoolRepository;
import com.bowe.meetstudent.repositories.UserRepository;
import com.bowe.meetstudent.services.RateService;
import com.bowe.meetstudent.support.ResetStateExtension;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@ExtendWith(ResetStateExtension.class)
@AutoConfigureMockMvc
@ActiveProfiles("test")
class RateServiceIntegrationTests {
    @Autowired RateService ratings;
    @Autowired MockMvc mvc;
    @Autowired EntityManagerFactory entities;
    @Autowired SchoolRepository schools;
    @Autowired UserRepository users;
    @Autowired RoleRepository roles;
    @Autowired CourseRepository courses;
    @Autowired ProgramRepository programs;

    @ParameterizedTest
    @ValueSource(strings = {"school", "program", "course"})
    void looksUpTheTargetAndUserAndWritesInOneTransaction(String target) throws Exception {
        var role = roles.save(Role.builder().name("ROLE_EXPERT").build());
        var expert = users.save(UserEntity.builder().email("expert@example.com")
                .role(role).expertStatus(ExpertStatus.APPROVED).build());
        var id = switch (target) {
            case "school" -> schools.save(School.builder().name("Dakar").build()).getId();
            case "program" -> programs.save(Program.builder().name("Sciences").build()).getId();
            case "course" -> courses.save(Course.builder().name("Maths").build()).getId();
            default -> throw new IllegalArgumentException(target);
        };
        var statistics = entities.unwrap(SessionFactory.class).getStatistics();
        var enabled = statistics.isStatisticsEnabled();
        statistics.setStatisticsEnabled(true);
        try {
            for (int expected : new int[]{201, 200}) {
                long before = statistics.getTransactionCount();
                mvc.perform(post("/api/v1/" + target + "-rates").contentType(MediaType.APPLICATION_JSON)
                                .content("{\"" + target + "Id\":" + id + ",\"note\":3}")
                                .with(TestDataUtil.mockUser(expert.getId(), "ROLE_EXPERT")))
                        .andExpect(status().is(expected));
                assertThat(statistics.getTransactionCount() - before).isEqualTo(1);
            }
        } finally {
            statistics.setStatisticsEnabled(enabled);
        }
    }

    @Test
    void ratingAgainKeepsTheIdentityAndOnlyChangesTheCommentWhenSupplied() {
        var school = schools.save(School.builder().name("Dakar").build());
        var student = users.save(UserEntity.builder().email("rating@example.com").build());
        var first = ratings.rateSchool(student.getId(), SchoolRateDTO.builder().id(900).createdBy(900)
                .schoolId(school.getId()).note(3.0).comment("Très bien").build());
        assertThat(first.created()).isTrue();
        assertThat(first.rate().getId()).isNotNull().isNotEqualTo(900);
        assertThat(first.rate().getCreatedBy()).isNull();
        assertThat(first.rate().getUserEntity()).isEqualTo(student);

        var next = ratings.rateSchool(student.getId(), SchoolRateDTO.builder()
                .schoolId(school.getId()).note(5.0).build());
        assertThat(next.created()).isFalse();
        assertThat(next.rate().getId()).isEqualTo(first.rate().getId());
        assertThat(next.rate().getNote()).isEqualTo(5.0);
        assertThat(next.rate().getComment()).isEqualTo("Très bien");

        var cleared = ratings.rateSchool(student.getId(), SchoolRateDTO.builder()
                .schoolId(school.getId()).note(4.0).comment("").build());
        assertThat(cleared.rate().getComment()).isEmpty();
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(ints = {999})
    void absentOrUnknownSchoolIsAFieldError(Integer schoolId) {
        var student = users.save(UserEntity.builder().email("rating@example.com").build());
        var request = SchoolRateDTO.builder().schoolId(schoolId).note(4.0).build();

        assertThatExceptionOfType(FieldValidationException.class)
                .isThrownBy(() -> ratings.rateSchool(student.getId(), request))
                .extracting(FieldValidationException::getField).isEqualTo("schoolId");
    }
}

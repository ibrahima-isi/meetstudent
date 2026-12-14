package com.bowe.meetstudent.integration.controllers;

import com.bowe.meetstudent.entities.Course;
import com.bowe.meetstudent.entities.Media;
import com.bowe.meetstudent.entities.Program;
import com.bowe.meetstudent.entities.School;
import com.bowe.meetstudent.entities.Tag;
import com.bowe.meetstudent.entities.embedded.Address;
import com.bowe.meetstudent.entities.enums.MediaCategory;
import com.bowe.meetstudent.entities.enums.MediaVisibility;
import com.bowe.meetstudent.entities.rates.SchoolRate;
import com.bowe.meetstudent.repositories.MediaRepository;
import com.bowe.meetstudent.repositories.SchoolRateRepository;
import com.bowe.meetstudent.repositories.SchoolRepository;
import com.bowe.meetstudent.repositories.TagRepository;
import com.bowe.meetstudent.support.ResetStateExtension;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@ExtendWith(ResetStateExtension.class)
@AutoConfigureMockMvc
@ActiveProfiles("test")
class SchoolCatalogueIntegrationTests {
    @Autowired MockMvc mvc;
    @Autowired EntityManagerFactory entities;
    @Autowired SchoolRepository schools;
    @Autowired SchoolRateRepository rates;
    @Autowired MediaRepository media;
    @Autowired TagRepository tags;

    @ParameterizedTest
    @ValueSource(strings = {"", "/search"})
    void oversizedPagesAreCapped(String suffix) throws Exception {
        mvc.perform(get("/api/v1/schools" + suffix + "?size=10000"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.size").value(200));
    }

    @ParameterizedTest
    @CsvSource({
            "?size=10,false",
            "?size=10,true",
            "/search?city=Dakar&program=0&tag=Public&sort=name&size=10,true",
            "/name/School?sort=name&size=10,true",
            "/address/Dakar?sort=name&size=10,true",
            "/address/country/Senegal?sort=name&size=10,true",
            "?sortRate=less&size=10,true"
    })
    void catalogueKeepsAllProgramsAndAConstantQueryBudget(String suffix, boolean photos) throws Exception {
        var path = "/api/v1/schools" + suffix;
        var tag = tags.save(Tag.builder().name("Public").build());
        var rated = school(0, tag, photos);
        rates.save(SchoolRate.builder().school(rated).note(3.0).build());
        rates.save(SchoolRate.builder().school(rated).note(4.0).build());
        school(1, tag, photos);
        var two = queries(path, 2, photos);

        for (int i = 2; i < 10; i++) school(i, tag, photos);
        var ten = queries(path, 10, photos);
        assertThat(ten).isEqualTo(two).isBetween(1L, 7L);
    }

    private long queries(String path, int count, boolean photos) throws Exception {
        var statistics = entities.unwrap(SessionFactory.class).getStatistics();
        var enabled = statistics.isStatisticsEnabled();
        statistics.setStatisticsEnabled(true);
        try {
            var before = statistics.getPrepareStatementCount();
            var response = mvc.perform(get(path))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.content.length()").value(count))
                    .andExpect(jsonPath("$.totalElements").value(count))
                    .andExpect(jsonPath("$.content[0].averageRate").value(3.5))
                    .andExpect(jsonPath("$.content[1].averageRate").value(nullValue()))
                    .andExpect(jsonPath("$.content[0].tags[0].name").value("Public"))
                    .andExpect(jsonPath("$.content[0].programs.length()").value(2))
                    .andExpect(jsonPath("$.content[0].programs[0].courses.length()").value(2));
            if (photos) {
                response.andExpect(jsonPath("$.content[0].logo.publicUrl").value("/uploads/public/SCHOOL_LOGO-0.jpg"))
                        .andExpect(jsonPath("$.content[0].cover.category").value("SCHOOL_COVER"))
                        .andExpect(jsonPath("$.content[0].programs[1].photo.category").value("PROGRAM_PHOTO"))
                        .andExpect(jsonPath("$.content[0].programs[1].courses[1].photo.category").value("COURSE_PHOTO"));
            } else {
                response.andExpect(jsonPath("$.content[0].logo").value(nullValue()))
                        .andExpect(jsonPath("$.content[0].programs[0].photo").value(nullValue()));
            }
            return statistics.getPrepareStatementCount() - before;
        } finally {
            statistics.setStatisticsEnabled(enabled);
        }
    }

    private School school(int index, Tag tag, boolean photos) {
        var school = School.builder().name("School " + index).tags(List.of(tag))
                .address(Address.builder().city("Dakar").country("Senegal").build()).build();
        if (photos) {
            school.setLogoMediaId(image(MediaCategory.SCHOOL_LOGO, index));
            school.setCoverMediaId(image(MediaCategory.SCHOOL_COVER, index));
        }
        for (int p = 0; p < 2; p++) {
            var program = Program.builder().name("Program " + p).build();
            if (photos) program.setPhotoMediaId(image(MediaCategory.PROGRAM_PHOTO, index * 2 + p));
            for (int c = 0; c < 2; c++) {
                var course = Course.builder().name("Course " + c).build();
                if (photos) course.setPhotoMediaId(image(MediaCategory.COURSE_PHOTO, index * 4 + p * 2 + c));
                program.addCourse(course);
            }
            school.addProgram(program);
        }
        return schools.save(school);
    }

    private int image(MediaCategory category, int index) {
        return media.save(Media.builder().category(category).visibility(MediaVisibility.PUBLIC)
                .storageKey("public/" + category + "-" + index + ".jpg").build()).getId();
    }
}

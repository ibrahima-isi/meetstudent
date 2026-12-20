package com.bowe.meetstudent.integration.controllers;

import com.bowe.meetstudent.support.ResetStateExtension;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static com.bowe.meetstudent.TestDataUtil.mockUser;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@ExtendWith(ResetStateExtension.class)
class RecognitionControllerIntegrationTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;

    @BeforeEach
    void seed() {
        jdbc.execute("""
                insert into schools (id, name, verified_name, country)
                values (1, 'Institut', 'Institut', 'Sénégal'), (2, 'University', 'University', 'Sénégal');
                insert into programs (id, school_id, name, level, verified_school_id, verified_name, verified_level)
                values (10, 1, 'Licence Finance', 'LICENCE', 1, 'Licence Finance', 'LICENCE'),
                       (11, 1, 'Master Finance', 'MASTER', 1, 'Master Finance', 'MASTER'),
                       (20, 2, 'Licence Finance', 'LICENCE', 2, 'Licence Finance', 'LICENCE');
                insert into school_habilitations
                (school_id, kind, reference, issued_year, ends_year, source_url, scope, programs_covered)
                values (1, 'AUTHORIZATION', 'HA-1', 2020, null, 'https://mesrisenegal.sn/act.pdf#page=5',
                        'Licences', 'Licence Finance'),
                       (1, 'APPROVAL', 'AP-2', 2019, 2020, 'https://www.mesrisenegal.sn/ap.pdf',
                        'Provisoire', '');
                insert into school_habilitation_programs (school_id, reference, program_id) values (1, 'HA-1', 10);
                insert into accreditations (id, code) values (1, 'ANAQ'), (2, 'CAMES');
                insert into program_accreditations
                (program_id, accreditation_id, starts, ends, source_url, source_reference, source_name)
                values (10, 1, 2025, 2030, 'https://anaqsup.sn/rapport.pdf', '101', 'Licence en finance'),
                       (10, 2, 2023, 2028, 'https://www.lecames.org/repertoire?page=1', '202', 'Licence finance'),
                       (11, 1, 2026, 2031, null, null, null);
                insert into program_decisions
                select program_id, code, source_reference, starts, ends, false, source_url, source_name
                from program_accreditations join accreditations on accreditation_id=accreditations.id
                where source_reference is not null;
                """);
    }

    @Test
    void pagesVerifiedResultsInFixedOrderEvenWhenAnEarlierSourceIsInvalid() throws Exception {
        jdbc.update("update school_habilitations set source_url='https://invalid.org' where reference='HA-1'");
        mvc.perform(get("/api/v1/schools/1/recognitions?page=1&size=1&sort=authority,desc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.content.length()").value(1))
                .andExpect(jsonPath("$.content[0].reference").value("101"));
    }

    @Test
    void refusalAndPreviousAwardAreDistinctAcrossProgramPages() throws Exception {
        jdbc.update("""
                insert into program_decisions values
                (10, 'ANAQ', '303', 2026, null, true, 'https://anaqsup.sn/decision', 'Licence Finance')
                """);
        mvc.perform(get("/api/v1/programs/10/recognitions?page=0&size=2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(4))
                .andExpect(jsonPath("$.content[1].kind").value("REFUSAL"))
                .andExpect(jsonPath("$.content[1].endsAt").value(nullValue()));
        mvc.perform(get("/api/v1/programs/10/recognitions?page=1&size=2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].reference").value("101"));
    }

    @Test
    void schoolListsEachActOnceAndIdentifiesEachRecognizedDiploma() throws Exception {
        mvc.perform(get("/api/v1/schools/1/recognitions"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(4))
                .andExpect(jsonPath("$.content[0].authority").value("MESRI"))
                .andExpect(jsonPath("$.content[0].kind").value("AUTHORIZATION"))
                .andExpect(jsonPath("$.content[0].reference").value("HA-1"))
                .andExpect(jsonPath("$.content[0].startsAt").value(2020))
                .andExpect(jsonPath("$.content[0].endsAt").value(nullValue()))
                .andExpect(jsonPath("$.content[0].programId").value(nullValue()))
                .andExpect(jsonPath("$.content[0].scope").value("Licences\nLicence Finance"))
                .andExpect(jsonPath("$.content[0].sourceUrl").value("https://mesrisenegal.sn/act.pdf#page=5"))
                .andExpect(jsonPath("$.content[1].kind").value("APPROVAL"))
                .andExpect(jsonPath("$.content[1].endsAt").value(2020))
                .andExpect(jsonPath("$.content[2].programId").value(10))
                .andExpect(jsonPath("$.content[3].programName").value("Licence Finance"));
    }

    @Test
    void programIncludesOnlyItsExplicitlyLinkedActsAndSourcedDecisions() throws Exception {
        mvc.perform(get("/api/v1/programs/10/recognitions"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(3))
                .andExpect(jsonPath("$.content[0].reference").value("HA-1"))
                .andExpect(jsonPath("$.content[0].programId").value(10))
                .andExpect(jsonPath("$.content[1].authority").value("ANAQ-Sup"))
                .andExpect(jsonPath("$.content[1].kind").value("ACCREDITATION"))
                .andExpect(jsonPath("$.content[1].scope").value("Licence en finance"))
                .andExpect(jsonPath("$.content[1].sourceUrl").value("https://anaqsup.sn/rapport.pdf"))
                .andExpect(jsonPath("$.content[1].startsAt").value(2025))
                .andExpect(jsonPath("$.content[1].endsAt").value(2030))
                .andExpect(jsonPath("$.content[2].authority").value("CAMES"))
                .andExpect(jsonPath("$.content[2].kind").value("RECOGNITION"))
                .andExpect(jsonPath("$.content[2].reference").value("202"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"schools/2", "programs/11", "programs/20"})
    void noImplicitCoverageOrCrossSchoolMatches(String path) throws Exception {
        mvc.perform(get("/api/v1/" + path + "/recognitions"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.content").isEmpty());
    }

    @ParameterizedTest
    @ValueSource(strings = {"schools", "programs"})
    void unknownTargetIsNotAnEmptyResult(String type) throws Exception {
        mvc.perform(get("/api/v1/" + type + "/999/recognitions")).andExpect(status().isNotFound());
    }

    @ParameterizedTest
    @ValueSource(strings = {"update schools set name='Renamed' where id=1",
            "update schools set country='France' where id=1",
            "update programs set name='Renamed' where id=10",
            "update programs set level='MASTER' where id=10",
            "update programs set school_id=2 where id=10"})
    void aDecisionCannotFollowAChangedIdentity(String edit) throws Exception {
        jdbc.update(edit);
        mvc.perform(get("/api/v1/programs/10/recognitions"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.content").isEmpty());
    }

    @Test
    void omitsEditedDatesAndFalseOrMissingSources() throws Exception {
        jdbc.update("update program_accreditations set ends=2040 where accreditation_id=1");
        jdbc.update("update program_accreditations set source_url='https://www.lecames.org.invalid/ref' where accreditation_id=2");
        jdbc.update("update school_habilitations set source_url='https://mesrisenegal.sn@invalid.org/act'");
        mvc.perform(get("/api/v1/schools/1/recognitions"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.content").isEmpty());
    }

    @Test
    void acceptsOnlyAnArchivedCopyOfTheOriginalMinistryDocument() throws Exception {
        var archive = "https://web.archive.org/web/20250502195732id_/https://mesrisenegal.sn/wp-content/uploads/2022/02/Liste-HA.pdf#page=5";
        jdbc.update("update school_habilitations set source_url=? where reference='HA-1'", archive);
        jdbc.update("update school_habilitations set source_url=? where reference='AP-2'",
                archive.replace("mesrisenegal.sn", "mesrisenegal.sn.invalid"));
        mvc.perform(get("/api/v1/schools/1/recognitions"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(3))
                .andExpect(jsonPath("$.content[0].sourceUrl").value(archive));
    }

    @Test
    void detailOffersASeparateListingSourceThatClientsCannotWrite() throws Exception {
        var schoolUrl = "https://www.sencampus.com/ecoles/institut";
        var programUrl = "https://www.sencampus.com/formations/master-2-management-Industries-gazieres-petrolieres";
        jdbc.update("update schools set source_url=? where id=1", schoolUrl);
        jdbc.update("update programs set source_url=? where id=10", programUrl);
        mvc.perform(patch("/api/v1/programs/10").with(mockUser("ROLE_ADMIN"))
                        .contentType("application/json")
                        .content("""
                                {"catalogueSourceUrl":"https://invalid.org/fake","availableSeats":25}
                                """))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/schools/1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.catalogueSourceUrl").value(schoolUrl));
        mvc.perform(get("/api/v1/programs/10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.availableSeats").value(25))
                .andExpect(jsonPath("$.catalogueSourceUrl").value(programUrl));
        jdbc.update("update schools set name='Not the same institution' where id=1");
        mvc.perform(get("/api/v1/schools/1")).andExpect(jsonPath("$.catalogueSourceUrl").doesNotExist());
        mvc.perform(get("/api/v1/programs/10")).andExpect(jsonPath("$.catalogueSourceUrl").doesNotExist());
    }

    @ParameterizedTest
    @ValueSource(strings = {"https://admission.urdfs.sn/formations/master-2-ris",
            "https://aims-senegal.org/structured-masters-program/"})
    void acceptsInstitutionalProgramListings(String url) throws Exception {
        jdbc.update("update programs set source_url=? where id=10", url);
        mvc.perform(get("/api/v1/programs/10"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.catalogueSourceUrl").value(url));
    }

    @ParameterizedTest
    @ValueSource(strings = {"https://www.sencampus.com/ecoles/school", "https://www.sencampus.com.invalid/formations/test",
            "javascript:alert(1)", "https://www.sencampus.com/formations/../ecoles/test"})
    void rejectsOtherAndInvalidProgramSources(String url) throws Exception {
        jdbc.update("update programs set source_url=? where id=10", url);
        mvc.perform(get("/api/v1/programs/10"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.catalogueSourceUrl").doesNotExist());
    }
}

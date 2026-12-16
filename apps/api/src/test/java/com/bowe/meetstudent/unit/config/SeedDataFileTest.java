package com.bowe.meetstudent.unit.config;

import com.bowe.meetstudent.config.seed.DevSeedRunner;
import com.bowe.meetstudent.config.seed.SeedData;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.Profile;
import org.springframework.core.io.ClassPathResource;

import java.util.HashSet;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.*;

/** Guards the shipped seed file against what the schema (and honesty about sources) requires. */
class SeedDataFileTest {

    private final SeedData data = read();

    private static SeedData read() {
        try (var in = new ClassPathResource("seed/senegal.json").getInputStream()) {
            return new ObjectMapper().readValue(in, SeedData.class);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void seedsOnlyOnDevAndDocker() {
        var profile = DevSeedRunner.class.getAnnotation(Profile.class);
        assertNotNull(profile);
        assertArrayEquals(new String[]{"dev", "docker"}, profile.value());
    }

    @Test
    void schoolsFitTheSchemaAndAreUnique() {
        assertFalse(data.schools().isEmpty());
        var names = new HashSet<String>();
        var codes = new HashSet<String>();
        for (var s : data.schools()) {
            assertTrue(s.name() != null && !s.name().isBlank() && s.name().length() <= 50, "name: " + s.name());
            assertTrue(names.add(s.name().toLowerCase()), "duplicate school: " + s.name());
            if (s.code() != null) {
                assertTrue(s.code().length() <= 5, "code too long: " + s.code());
                assertTrue(codes.add(s.code().toUpperCase()), "duplicate code: " + s.code());
            }
            assertTrue(s.city() != null && !s.city().isBlank(), "city missing: " + s.name());
            assertTrue(s.city().length() <= 255 && (s.location() == null || s.location().length() <= 255));
        }
    }

    @Test
    void everySchoolCitesItsSource() {
        for (var s : data.schools()) {
            assertTrue(s.source() != null && s.source().startsWith("http"), "no source for " + s.name());
        }
    }

    @Test
    void programsFitTheSchemaAndAreUniquePerSchool() {
        var allowedLevels = java.util.Set.of("BTS_DUT", "LICENCE", "MASTER", "DOCTORAT", "AUTRE");
        for (var s : data.schools()) {
            var seen = new HashSet<String>();
            for (var p : s.programs()) {
                assertTrue(p.name() != null && !p.name().isBlank() && p.name().length() <= 50,
                        "program name too long/blank in " + s.name() + ": " + p.name());
                assertTrue(seen.add(p.name().toLowerCase()), "duplicate program in " + s.name() + ": " + p.name());
                assertTrue(p.duration() == null || (p.duration() >= 1 && p.duration() <= 10));
                assertNotNull(p.level(), "level missing on " + p.name() + " in " + s.name());
                assertTrue(allowedLevels.contains(p.level()), "invalid level " + p.level() + " on " + p.name());
                assertNotNull(p.availableSeats(), "availableSeats missing on " + p.name() + " in " + s.name());
                assertTrue(p.availableSeats() >= 0 && p.availableSeats() <= 100000,
                        "availableSeats out of range on " + p.name());
                assertNotNull(p.annualFee(), "annualFee missing on " + p.name() + " in " + s.name());
                assertTrue(p.annualFee().signum() >= 0 && p.annualFee().scale() <= 2,
                        "annualFee invalid on " + p.name());
                assertTrue(p.description() == null || p.description().length() <= 1000,
                        "program description too long on " + p.name());
                assertFalse(p.courses().isEmpty(), "courses missing on " + p.name() + " in " + s.name());
                var seenCourses = new HashSet<String>();
                for (var c : p.courses()) {
                    assertTrue(c.name() != null && !c.name().isBlank() && c.name().length() <= 50, "course name: " + c.name());
                    assertTrue(seenCourses.add(c.name().toLowerCase()), "duplicate course in " + p.name() + ": " + c.name());
                    assertTrue(c.description() != null && !c.description().isBlank() && c.description().length() <= 1000,
                            "course description missing or too long on " + c.name());
                }
            }
        }
    }

    @Test
    void coursesMatchProgramDomainsWithoutGenericPlaceholders() {
        var aiProgramKeywords = java.util.List.of("big data", "data science", "intelligence", "intelligences");
        for (var s : data.schools()) {
            for (var p : s.programs()) {
                var programLower = p.name().toLowerCase();
                var courseNames = p.courses().stream().map(SeedData.CourseSeed::name).collect(Collectors.toSet());
                assertFalse(courseNames.contains("Fondamentaux de la discipline"),
                        "generic placeholder course on " + s.name() + " / " + p.name());
                if (aiProgramKeywords.stream().noneMatch(programLower::contains)) {
                    assertFalse(courseNames.contains("Apprentissage automatique"),
                            "AI course misassigned to " + s.name() + " / " + p.name());
                }
                if (programLower.contains("éducation") || programLower.startsWith("série ")) {
                    assertFalse(courseNames.contains("Mathématiques pour l'ingénieur"),
                            "engineering course misassigned to " + s.name() + " / " + p.name());
                }
            }
        }
    }

    @Test
    void everyReferencedTagAndAccreditationIsDeclared() {
        var tags = data.tags().stream().map(SeedData.TagSeed::name).collect(Collectors.toSet());
        var codes = data.accreditations().stream().map(SeedData.AccreditationSeed::code).collect(Collectors.toSet());
        for (var s : data.schools()) {
            for (var t : s.tags()) assertTrue(tags.contains(t), "undeclared tag " + t + " on " + s.name());
            for (var p : s.programs()) {
                for (var a : p.accreditations()) assertTrue(codes.contains(a.code()), "undeclared accreditation " + a.code());
            }
        }
        for (var a : data.accreditations()) {
            assertTrue(a.code().length() <= 5 && a.name().length() <= 50, a.code());
            assertTrue(a.description() == null || a.description().length() <= 255, a.code());
        }
    }
}

package com.bowe.meetstudent.services;

import com.bowe.meetstudent.dto.CourseRateDTO;
import com.bowe.meetstudent.dto.ProgramRateDTO;
import com.bowe.meetstudent.dto.RateDTO;
import com.bowe.meetstudent.dto.SchoolRateDTO;
import com.bowe.meetstudent.entities.Rate;
import com.bowe.meetstudent.entities.rates.CourseRate;
import com.bowe.meetstudent.entities.rates.ProgramRate;
import com.bowe.meetstudent.entities.rates.SchoolRate;
import com.bowe.meetstudent.exceptions.ConflictException;
import com.bowe.meetstudent.exceptions.FieldValidationException;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Optional;
import java.util.function.Function;
import java.util.function.UnaryOperator;

@Service
@Transactional
@RequiredArgsConstructor
public class RateService {
    private final UserService users;
    private final SchoolService schools;
    private final SchoolRateService schoolRates;
    private final ProgramService programs;
    private final ProgramRateService programRates;
    private final CourseService courses;
    private final CourseRateService courseRates;

    public record Result<R extends Rate>(R rate, boolean created) {}

    public Result<SchoolRate> rateSchool(Integer userId, SchoolRateDTO dto) {
        var school = target("schoolId", dto.getSchoolId(), schools::getSchoolById, "School");
        return upsert(userId, dto, new SchoolRate(school),
                id -> schoolRates.findByUserAndSchool(id, school.getId()), schoolRates::save);
    }

    public Result<ProgramRate> rateProgram(Integer userId, ProgramRateDTO dto) {
        var program = target("programId", dto.getProgramId(), programs::findById, "Program");
        return upsert(userId, dto, new ProgramRate(program),
                id -> programRates.findByUserAndProgram(id, program.getId()), programRates::save);
    }

    public Result<CourseRate> rateCourse(Integer userId, CourseRateDTO dto) {
        var course = target("courseId", dto.getCourseId(), courses::findById, "Course");
        return upsert(userId, dto, new CourseRate(course),
                id -> courseRates.findByUserAndCourse(id, course.getId()), courseRates::save);
    }

    private <T> T target(String field, Integer id, Function<Integer, Optional<T>> lookup, String name) {
        if (id == null) throw new FieldValidationException(field, name + " ID is required");
        return lookup.apply(id).orElseThrow(() -> new FieldValidationException(field, name + " not found"));
    }

    private <R extends Rate> Result<R> upsert(Integer userId, RateDTO dto, R candidate,
                                              Function<Integer, Optional<R>> find, UnaryOperator<R> save) {
        var user = users.resolveAuthenticatedUser(userId, dto.getUserId());
        var existing = find.apply(user.getId());
        // Build a fresh entity for inserts so client identity and audit fields never reach persistence.
        var rate = existing.orElse(candidate);
        rate.setUserEntity(user);
        rate.setNote(dto.getNote());
        // An omitted comment keeps the previous one. An empty string clears it.
        if (dto.getComment() != null) rate.setComment(dto.getComment());
        try {
            return new Result<>(save.apply(rate), existing.isEmpty());
        } catch (DataIntegrityViolationException ex) {
            if (!UniqueRateViolation.matches(ex)) throw ex;
            throw new ConflictException("Vous avez déjà noté cet élément");
        }
    }
}

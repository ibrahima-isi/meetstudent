package com.bowe.meetstudent.services;

import com.bowe.meetstudent.entities.Course;
import com.bowe.meetstudent.exceptions.ConflictException;
import com.bowe.meetstudent.exceptions.FieldValidationException;
import com.bowe.meetstudent.repositories.CourseRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Optional;

@Service
@RequiredArgsConstructor
public class CourseService {

    private final CourseRepository courseRepository;
    private final MediaService mediaService;
    private final EntityImageValidator imageValidator;

    @Transactional
    public Course save(Course course) {
        imageValidator.requireCoursePhoto(course.getPhotoMediaId(), null);
        if (course.getCode() != null && (course.getId() == null
                ? courseRepository.existsByCodeIgnoreCase(course.getCode())
                : courseRepository.existsByCodeIgnoreCaseAndIdNot(course.getCode(), course.getId()))) {
            throw new ConflictException("A course with this code already exists");
        }
        course.setDescription(normalizeDescription(course.getDescription()));
        return this.courseRepository.save(course);
    }

    /** Blank means "no description": stored as null, otherwise stripped. */
    private static String normalizeDescription(String description) {
        return description == null || description.isBlank() ? null : description.strip();
    }

    public Page<Course> findAll(Pageable pageable) {
        return this.courseRepository.findAll(pageable);
    }

    public Optional<Course> findById(int id) {
        return this.courseRepository.findById(id);
    }

    public Page<Course> findByName(String name, Pageable pageable) {
        String safeName = (name == null) ? "" : name;
        return this.courseRepository.findByNameContainingIgnoreCase(safeName, pageable);
    }

    public boolean exists(int id) {
        return this.courseRepository.existsById(id);
    }

    @Transactional
    public void delete(int id) {
        this.courseRepository.findById(id).ifPresent(course -> {
            mediaService.deleteById(course.getPhotoMediaId());
            this.courseRepository.deleteById(id);
        });
    }

    public Page<Course> findAllOrderByRateDesc(Pageable pageable) {
        return courseRepository.findAllByOrderByAverageRateDesc(pageable);
    }

    public Page<Course> findAllOrderByRateAsc(Pageable pageable) {
        return courseRepository.findAllByOrderByAverageRateAsc(pageable);
    }

    @Transactional
    public Course patch(Integer id, Course updates) {
        return courseRepository.findById(id).map(existing -> {
            if (updates.getCode() != null && courseRepository.existsByCodeIgnoreCaseAndIdNot(updates.getCode(), id)) {
                throw new ConflictException("A course with this code already exists");
            }
            imageValidator.requireCoursePhoto(updates.getPhotoMediaId(), existing.getPhotoMediaId());
            if (updates.getPhotoMediaId() != null
                    && !updates.getPhotoMediaId().equals(existing.getPhotoMediaId())) {
                mediaService.deleteById(existing.getPhotoMediaId());
            }

            if (updates.getName() != null) existing.setName(updates.getName());
            if (updates.getCode() != null) existing.setCode(updates.getCode());
            if (updates.getDescription() != null) existing.setDescription(normalizeDescription(updates.getDescription()));
            if (updates.getDurationHours() != null) existing.setDurationHours(updates.getDurationHours());
            if (updates.getSemester() != null) existing.setSemester(updates.getSemester());
            if (updates.getPhotoMediaId() != null) existing.setPhotoMediaId(updates.getPhotoMediaId());
            var program = updates.getProgram();
            if (program != null && (existing.getProgram() == null
                    || !program.getId().equals(existing.getProgram().getId()))) {
                if (program.getSchool() == null) {
                    throw new FieldValidationException("programId", "Program must belong to a school");
                }
                existing.setProgram(program);
            }
            
            return courseRepository.save(existing);
        }).orElseThrow(() -> new com.bowe.meetstudent.exceptions.ResourceNotFoundException("Course not found"));
    }
}

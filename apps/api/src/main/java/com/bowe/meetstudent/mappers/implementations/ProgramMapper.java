package com.bowe.meetstudent.mappers.implementations;

import com.bowe.meetstudent.dto.MediaDTO;
import com.bowe.meetstudent.dto.ProgramDTO;
import com.bowe.meetstudent.entities.Program;
import com.bowe.meetstudent.mappers.Mapper;
import com.bowe.meetstudent.services.MediaService;
import lombok.RequiredArgsConstructor;
import org.modelmapper.ModelMapper;
import org.springframework.stereotype.Component;

import java.util.function.Function;

@Component
@RequiredArgsConstructor
public class ProgramMapper implements Mapper<Program, ProgramDTO> {

    private final ModelMapper modelMapper;
    private final MediaService mediaService;
    private final MediaMapper mediaMapper;
    private final CourseMapper courseMapper;

    @Override
    public ProgramDTO toDTO(Program program) {
        return toDTO(program, id -> mediaService.findById(id).map(mediaMapper::toDTO).orElse(null));
    }

    ProgramDTO toDTO(Program program, Function<Integer, MediaDTO> image) {
        ProgramDTO dto = modelMapper.map(program, ProgramDTO.class);
        dto.setPhotoMediaId(program.getPhotoMediaId());
        dto.setPhoto(image.apply(program.getPhotoMediaId()));
        var school = program.getSchool();
        dto.setSchoolName(school == null ? null : school.getName());
        dto.setSchoolCode(school == null ? null : school.getCode());
        // ModelMapper only builds a stub photo (id) for nested courses; map them fully.
        if (program.getCourses() != null) {
            dto.setCourses(program.getCourses().stream().map(course -> courseMapper.toDTO(course, image)).toList());
        }
        return dto;
    }

    @Override
    public Program toEntity(ProgramDTO programDTO) {
        Program program = modelMapper.map(programDTO, Program.class);
        program.setPhotoMediaId(programDTO.getPhotoMediaId());
        if (programDTO.getSchoolId() == null) {
            program.setSchool(null);
        }
        linkNewCourses(program);
        return program;
    }

    static void linkNewCourses(Program program) {
        if (program.getCourses() == null) return;
        program.getCourses().forEach(course -> {
            course.setId(null);
            course.setProgram(program);
        });
    }
}

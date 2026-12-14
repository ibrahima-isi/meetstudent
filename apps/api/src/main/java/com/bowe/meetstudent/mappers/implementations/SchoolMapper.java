package com.bowe.meetstudent.mappers.implementations;

import com.bowe.meetstudent.dto.MediaDTO;
import com.bowe.meetstudent.dto.SchoolDTO;
import com.bowe.meetstudent.entities.School;
import com.bowe.meetstudent.mappers.Mapper;
import com.bowe.meetstudent.services.MediaService;
import com.bowe.meetstudent.services.SchoolService.CatalogueEntry;
import lombok.RequiredArgsConstructor;
import org.modelmapper.ModelMapper;
import org.springframework.stereotype.Component;

import java.util.function.Function;

@Component
@RequiredArgsConstructor
public class SchoolMapper implements Mapper<School, SchoolDTO> {

    private final ModelMapper modelMapper;
    private final MediaService mediaService;
    private final MediaMapper mediaMapper;
    private final ProgramMapper programMapper;

    @Override
    public SchoolDTO toDTO(School school) {
        return toDTO(school, id -> mediaService.findById(id).map(mediaMapper::toDTO).orElse(null));
    }

    public SchoolDTO toDTO(CatalogueEntry entry) {
        var dto = toDTO(entry.school(), id -> {
            var media = entry.images().get(id);
            return media == null ? null : mediaMapper.toDTO(media);
        });
        dto.setAverageRate(entry.averageRate());
        return dto;
    }

    private SchoolDTO toDTO(School school, Function<Integer, MediaDTO> image) {
        SchoolDTO dto = modelMapper.map(school, SchoolDTO.class);
        dto.setLogoMediaId(school.getLogoMediaId());
        dto.setCoverMediaId(school.getCoverMediaId());
        dto.setLogo(image.apply(school.getLogoMediaId()));
        dto.setCover(image.apply(school.getCoverMediaId()));
        // ModelMapper only builds a stub photo (id) for nested programs; map them fully.
        if (school.getPrograms() != null) {
            dto.setPrograms(school.getPrograms().stream().map(program -> programMapper.toDTO(program, image)).toList());
        }
        return dto;
    }

    @Override
    public School toEntity(SchoolDTO schoolDTO) {
        School school = modelMapper.map(schoolDTO, School.class);
        school.setLogoMediaId(schoolDTO.getLogoMediaId());
        school.setCoverMediaId(schoolDTO.getCoverMediaId());
        if (school.getPrograms() != null) {
            school.getPrograms().forEach(p -> {
                p.setSchool(school);
                if (p.getCourses() != null) {
                    p.getCourses().forEach(c -> c.setProgram(p));
                }
            });
        }
        return school;
    }
}

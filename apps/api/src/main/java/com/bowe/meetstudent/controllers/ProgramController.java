package com.bowe.meetstudent.controllers;

import com.bowe.meetstudent.dto.ProgramDTO;
import com.bowe.meetstudent.exceptions.FieldValidationException;
import com.bowe.meetstudent.entities.Program;
import com.bowe.meetstudent.entities.School;
import com.bowe.meetstudent.exceptions.ResourceNotFoundException;
import com.bowe.meetstudent.mappers.implementations.ProgramMapper;
import com.bowe.meetstudent.services.MediaWriteGate;
import com.bowe.meetstudent.services.RecognitionService;
import com.bowe.meetstudent.services.ProgramService;
import com.bowe.meetstudent.services.SchoolService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.modelmapper.ModelMapper;
import org.springdoc.core.annotations.ParameterObject;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.SortDefault;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.validation.annotation.Validated;
import com.bowe.meetstudent.dto.validation.OnCreate;
import jakarta.validation.groups.Default;


import java.util.Optional;

import com.bowe.meetstudent.dto.ProgramAccreditationDTO;
import com.bowe.meetstudent.dto.ProgramLevelCount;
import com.bowe.meetstudent.entities.ProgramAccreditation;
import com.bowe.meetstudent.mappers.implementations.ProgramAccreditationMapper;
import com.bowe.meetstudent.services.ProgramAccreditationService;
import com.bowe.meetstudent.services.ProgramRateService;
import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping(path = "/api/v1/programs")
@Tag(name = "05. Programs", description = "Endpoints for managing educational programs (Degrees, Certifications, etc.)")
public class ProgramController {

    private static final SortAllowlist SORTABLE = SortAllowlist.of(Program.class,
            "id", "name", "code", "duration", "level", "annualFee", "availableSeats");

    private final ProgramService programService;
    private final SchoolService schoolService;
    private final ProgramMapper programMapper;
    private final ModelMapper modelMapper;
    private final ProgramAccreditationService programAccreditationService;
    private final ProgramAccreditationMapper programAccreditationMapper;
    private final ProgramRateService programRateService;
    private final MediaWriteGate mediaWriteGate;
    private final RecognitionService recognitions;

    @PostMapping(path = "/{programId}/accreditations/{accreditationId}")
    @Operation(summary = "Link an accreditation to a program", description = "Associates a specific accreditation with a program, specifying start and end years.")
    @ApiResponse(responseCode = "201", description = "Accreditation linked successfully")
    @ApiResponse(responseCode = "404", description = "Program or Accreditation not found")
    @ApiResponse(responseCode = "409", description = "Accreditation is already linked to this program")
    public ResponseEntity<ProgramAccreditationDTO> linkAccreditation(
            @Parameter(description = "ID of the program") @PathVariable Integer programId,
            @Parameter(description = "ID of the accreditation") @PathVariable Integer accreditationId,
            @Parameter(description = "Year the accreditation starts") @RequestParam Integer startsAt,
            @Parameter(description = "Year the accreditation expires") @RequestParam Integer endsAt) {
        ProgramAccreditation linked = programAccreditationService.addAccreditationToProgram(programId, accreditationId, startsAt, endsAt);
        return new ResponseEntity<>(programAccreditationMapper.toDTO(linked), HttpStatus.CREATED);
    }

    @GetMapping(path = "/{programId}/accreditations/{accreditationId}")
    @Operation(summary = "Get a specific accreditation for a program", description = "Retrieves details of a specific accreditation linked to a program.")
    @ApiResponse(responseCode = "200", description = "Program accreditation found")
    @ApiResponse(responseCode = "404", description = "Association not found")
    public ResponseEntity<ProgramAccreditationDTO> getProgramAccreditation(
            @Parameter(description = "ID of the program") @PathVariable Integer programId,
            @Parameter(description = "ID of the accreditation") @PathVariable Integer accreditationId) {
        return programAccreditationService.findById(programId, accreditationId)
                .map(pa -> ResponseEntity.ok(programAccreditationMapper.toDTO(pa)))
                .orElseThrow(() -> new ResourceNotFoundException("Program accreditation not found"));
    }

    @PutMapping(path = "/{programId}/accreditations/{accreditationId}")
    @Operation(summary = "Update an accreditation for a program", description = "Updates the start and end years of a specific accreditation linked to a program.")
    @ApiResponse(responseCode = "200", description = "Accreditation updated successfully")
    @ApiResponse(responseCode = "404", description = "Association not found")
    public ResponseEntity<ProgramAccreditationDTO> updateAccreditation(
            @Parameter(description = "ID of the program") @PathVariable Integer programId,
            @Parameter(description = "ID of the accreditation") @PathVariable Integer accreditationId,
            @Parameter(description = "Year the accreditation starts") @RequestParam Integer startsAt,
            @Parameter(description = "Year the accreditation expires") @RequestParam Integer endsAt) {
        ProgramAccreditation updated = programAccreditationService.updateAccreditationForProgram(programId, accreditationId, startsAt, endsAt);
        return ResponseEntity.ok(programAccreditationMapper.toDTO(updated));
    }

    @DeleteMapping(path = "/{programId}/accreditations/{accreditationId}")
    @Operation(summary = "Unlink an accreditation from a program", description = "Removes the association between a program and an accreditation.")
    @ApiResponse(responseCode = "204", description = "Accreditation unlinked successfully")
    @ApiResponse(responseCode = "404", description = "Association not found")
    public ResponseEntity<Void> unlinkAccreditation(
            @Parameter(description = "ID of the program") @PathVariable Integer programId,
            @Parameter(description = "ID of the accreditation") @PathVariable Integer accreditationId) {
        programAccreditationService.removeAccreditationFromProgram(programId, accreditationId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping(path = "/{programId}/accreditations")
    @Operation(summary = "Get all accreditations for a program", description = "Retrieves a list of all accreditations currently held by the specified program.")
    @ApiResponse(responseCode = "200", description = "List of program accreditations retrieved")
    public ResponseEntity<List<ProgramAccreditationDTO>> getProgramAccreditations(
            @Parameter(description = "ID of the program") @PathVariable Integer programId) {
        List<ProgramAccreditationDTO> list = programAccreditationService.findByProgramId(programId)
                .stream()
                .map(programAccreditationMapper::toDTO)
                .toList();
        return ResponseEntity.ok(list);
    }

    @PostMapping
    @Operation(summary = "Create a new program", description = "A school is required when the program includes courses.")
    @ApiResponse(responseCode = "201", description = "Program created successfully")
    @ApiResponse(responseCode = "400", description = "Invalid School ID or input data")
    @ApiResponse(responseCode = "409", description = "Program code already exists")
    public ResponseEntity<ProgramDTO> create(@RequestBody @Validated({Default.class, OnCreate.class}) ProgramDTO programDTO) {
        try (var ignored = mediaWriteGate.enterWrite()) {
            Program program = programMapper.toEntity(programDTO);
            program.setId(null);

            if (programDTO.getSchoolId() != null) {
                Optional<School> schoolOpt = schoolService.getSchoolById(programDTO.getSchoolId());
                if (schoolOpt.isEmpty()) {
                    throw new FieldValidationException("schoolId", "School not found");
                }
                program.setSchool(schoolOpt.get());
            } else {
                if (program.getCourses() != null && !program.getCourses().isEmpty()) {
                    throw new FieldValidationException("schoolId", "A program with courses must belong to a school");
                }
                program.setSchool(null);
            }

            Program savedProgram = programService.save(program);
            return new ResponseEntity<>(programMapper.toDTO(savedProgram), HttpStatus.CREATED);
        }
    }

    @GetMapping
    @Operation(summary = "Get all programs (paginated)", description = """
            Programs include their average rating. With sortRate=most, the response also includes reviewCount.
            The default order is name then id. An explicit sort on id, name, code, duration, level, annualFee or
            availableSeats replaces that order. Other properties return 400. With sortRate, these fields break ties.
            """)
    @ApiResponse(responseCode = "200", description = "List of programs retrieved")
    public Page<ProgramDTO> getPrograms(
            @Parameter(description = "'most' orders by review count then average rating, both descending. 'less' orders by average rating ascending.")
            @RequestParam(required = false) String sortRate,
            @ParameterObject @SortDefault(sort = {"name", "id"}) Pageable pageable) {
        SORTABLE.check(pageable);

        if ("most".equalsIgnoreCase(sortRate)) {
            return programService.findRankedPrograms(pageable).map(row -> {
                ProgramDTO dto = programMapper.toDTO(row.program());
                dto.setAverageRate(row.averageRate());
                dto.setReviewCount(row.reviewCount());
                return dto;
            });
        }

        Page<Program> programPage = "less".equalsIgnoreCase(sortRate)
                ? programService.findAllOrderByRateAsc(pageable)
                : programService.findAll(pageable);
        return programPage.map(this::toRatedDto);
    }

    @GetMapping(path = "/{id}")
    @Operation(summary = "Get a program by ID", description = "Retrieves details of a specific program using its unique ID.")
    @ApiResponse(responseCode = "200", description = "Program found")
    @ApiResponse(responseCode = "404", description = "Program not found")
    public ResponseEntity<ProgramDTO> getProgramById(
            @Parameter(description = "ID of the program to retrieve") @PathVariable int id) {
        return programService.findById(id)
                .map(program -> {
                    ProgramDTO dto = programMapper.toDTO(program);
                    dto.setCatalogueSourceUrl(recognitions.programSource(id));
                    dto.setAverageRate(programRateService.getAverageNoteByProgramId(program.getId()));
                    return new ResponseEntity<>(dto, HttpStatus.OK);
                })
                .orElseThrow(() -> new ResourceNotFoundException("Program not found"));
    }

    @GetMapping(path = "/name/{name}")
    @Operation(summary = "Search programs by name or subject (paginated)", description = "Matches name fragments and curated French and English computing topics before pagination. Each result carries its school (schoolId, schoolName, schoolCode; null when the program has no school). Without ?sort= results are ordered by name, then id; an explicit ?sort= on id, name, code, duration, level, annualFee or availableSeats replaces that order and any other property answers 400.")
    @ApiResponse(responseCode = "200", description = "Search results retrieved")
    public Page<ProgramDTO> getProgramByName(
            @Parameter(description = "Name fragment or subject") @PathVariable String name,
            @ParameterObject @SortDefault(sort = {"name", "id"}) Pageable pageable) {
        SORTABLE.check(pageable);
        return programService.findByName(name, pageable).map(this::toRatedDto);
    }

    @GetMapping(path = "/search")
    @Operation(summary = "Filter programs by level and optional name or subject", description = "Uses the same pagination and sorting as the program catalogue.")
    @ApiResponse(responseCode = "200", description = "Filtered programs retrieved")
    public Page<ProgramDTO> searchByLevel(
            @RequestParam String level,
            @RequestParam(defaultValue = "") String name,
            @ParameterObject @SortDefault(sort = {"name", "id"}) Pageable pageable) {
        SORTABLE.check(pageable);
        return programService.searchByLevel(level, name, pageable).map(this::toRatedDto);
    }

    @GetMapping(path = "/levels")
    @Operation(summary = "Count programs by level for an optional name fragment or subject")
    @ApiResponse(responseCode = "200", description = "Programme level counts retrieved")
    public List<ProgramLevelCount> countByLevel(@RequestParam(defaultValue = "") String name) {
        return programService.countByLevel(name);
    }

    private ProgramDTO toRatedDto(Program program) {
        ProgramDTO dto = programMapper.toDTO(program);
        dto.setAverageRate(programRateService.getAverageNoteByProgramId(program.getId()));
        return dto;
    }

    @PutMapping(path = "/{id}")
    @Operation(summary = "Update a program by ID", description = "Performs a full update of an existing program.")
    @ApiResponse(responseCode = "200", description = "Program updated successfully")
    @ApiResponse(responseCode = "404", description = "Program not found")
    @ApiResponse(responseCode = "400", description = "Invalid School ID")
    @ApiResponse(responseCode = "409", description = "Program code already exists")
    public ResponseEntity<ProgramDTO> update(
            @RequestBody @Validated ProgramDTO newProgramDTO,
            @Parameter(description = "ID of the program to update") @PathVariable int id) {
        try (var ignored = mediaWriteGate.enterWrite()) {
            Program updates = programMapper.toEntity(newProgramDTO);
            if (newProgramDTO.getSchoolId() != null) {
                Optional<School> schoolOpt = schoolService.getSchoolById(newProgramDTO.getSchoolId());
                if (schoolOpt.isEmpty()) throw new FieldValidationException("schoolId", "School not found");
                updates.setSchool(schoolOpt.get());
            }

            Program saved = programService.patch(id, updates);
            return ResponseEntity.ok(programMapper.toDTO(saved));
        }
    }

    @PatchMapping(path = "/{id}")
    @Operation(summary = "Partially update a program by ID", description = "Updates only the provided fields of an existing program.")
    @ApiResponse(responseCode = "200", description = "Program patched successfully")
    @ApiResponse(responseCode = "404", description = "Program not found")
    @ApiResponse(responseCode = "400", description = "Invalid School ID")
    @ApiResponse(responseCode = "409", description = "Program code already exists")
    public ResponseEntity<ProgramDTO> patch(
            @RequestBody @Validated ProgramDTO programDTO,
            @Parameter(description = "ID of the program to patch") @PathVariable int id) {
        try (var ignored = mediaWriteGate.enterWrite()) {
            Program updates = programMapper.toEntity(programDTO);
            if (programDTO.getSchoolId() != null) {
                Optional<School> schoolOpt = schoolService.getSchoolById(programDTO.getSchoolId());
                if (schoolOpt.isEmpty()) throw new FieldValidationException("schoolId", "School not found");
                updates.setSchool(schoolOpt.get());
            }

            Program saved = programService.patch(id, updates);
            return ResponseEntity.ok(programMapper.toDTO(saved));
        }
    }

    @DeleteMapping(path = "/{id}")
    @Operation(summary = "Delete a program by ID", description = "Removes a program from the system.")
    @ApiResponse(responseCode = "200", description = "Program deleted successfully")
    @ApiResponse(responseCode = "404", description = "Program not found")
    public ResponseEntity<ProgramDTO> delete(@Parameter(description = "ID of the program to delete") @PathVariable int id) {
        try (var ignored = mediaWriteGate.enterWrite()) {
            return programService.findById(id).map(toDelete -> {
                // Map to DTO BEFORE deleting: the entity's lazy collections cannot be
                // resolved once it has been removed from the session.
                ProgramDTO dto = programMapper.toDTO(toDelete);
                programService.delete(toDelete.getId());
                return new ResponseEntity<>(dto, HttpStatus.OK);
            }).orElseThrow(() -> new ResourceNotFoundException("Program not found"));
        }
    }
}

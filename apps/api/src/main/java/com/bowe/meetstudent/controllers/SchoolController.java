package com.bowe.meetstudent.controllers;

import com.bowe.meetstudent.dto.SchoolDTO;
import com.bowe.meetstudent.entities.School;
import com.bowe.meetstudent.mappers.implementations.SchoolMapper;
import com.bowe.meetstudent.services.MediaWriteGate;
import com.bowe.meetstudent.services.SchoolRateService;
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


import java.util.List;
import java.util.Optional;

@RestController
@RequiredArgsConstructor
@RequestMapping(path = "/api/v1/schools")
@Tag(name = "04. Schools", description = "Endpoints for managing schools and universities")
public class SchoolController {

    private static final SortAllowlist SORTABLE =
            SortAllowlist.of(School.class, "id", "name", "code", "address.city", "address.country");

    private final SchoolService schoolService;
    private final SchoolMapper schoolMapper;
    private final SchoolRateService schoolRateService;
    private final ModelMapper modelMapper;
    private final MediaWriteGate mediaWriteGate;

    @PostMapping
    @Operation(summary = "Create a new school", description = "Adds a new school/university to the platform.")
    @ApiResponse(responseCode = "201", description = "School created successfully")
    @ApiResponse(responseCode = "400", description = "Invalid input data")
    public ResponseEntity<SchoolDTO> create(@RequestBody @Validated({Default.class, OnCreate.class}) SchoolDTO schoolDTO) {
        try (var ignored = mediaWriteGate.enterWrite()) {
            School school = schoolMapper.toEntity(schoolDTO);
            var savedSchool = this.schoolService.save(school);
            SchoolDTO savedSchoolDto = schoolMapper.toDTO(savedSchool);
            return new ResponseEntity<>(savedSchoolDto, HttpStatus.CREATED);
        }
    }

    @GetMapping
    @Operation(summary = "Get all schools (paginated)", description = "Provides a paginated list of all schools, including their average ratings. Can be sorted by rating (most/less). Without ?sort= results are ordered by name, then id; an explicit ?sort= on id, name, code, address.city or address.country replaces that order and any other property answers 400. With ?sortRate= the rate comes first and that order only breaks ties.")
    @ApiResponse(responseCode = "200", description = "List of schools retrieved")
    public Page<SchoolDTO> getSchools(
            @Parameter(description = "Sort by rate: 'most' for highest rated, 'less' for lowest rated") 
            @RequestParam(required = false) String sortRate,
            @ParameterObject @SortDefault(sort = {"name", "id"}) Pageable pageable) {
        SORTABLE.check(pageable);

        Page<School> schoolPage;
        if ("most".equalsIgnoreCase(sortRate)) {
            schoolPage = schoolService.findAllOrderByRateDesc(pageable);
        } else if ("less".equalsIgnoreCase(sortRate)) {
            schoolPage = schoolService.findAllOrderByRateAsc(pageable);
        } else {
            schoolPage = schoolService.findAll(pageable);
        }

        return schoolPage.map(school -> {
            SchoolDTO dto = schoolMapper.toDTO(school);
            dto.setAverageRate(schoolRateService.getAverageNoteBySchoolId(school.getId()));
            return dto;
        });
    }

    @GetMapping(path = "/{id}")
    @Operation(summary = "Get a school by ID", description = "Retrieves detailed information about a school using its ID.")
    @ApiResponse(responseCode = "200", description = "School found")
    @ApiResponse(responseCode = "404", description = "School not found")
    public ResponseEntity<SchoolDTO> getSchoolById(
        @Parameter(description = "ID of the school to retrieve") @PathVariable int id) {
        return this.schoolService.getSchoolById(id)
                .map(school -> {
                    SchoolDTO schoolDTO = schoolMapper.toDTO(school);
                    schoolDTO.setAverageRate(schoolRateService.getAverageNoteBySchoolId(school.getId()));
                    return new ResponseEntity<>(schoolDTO, HttpStatus.OK);
                })
                .orElse(new ResponseEntity<>(HttpStatus.NOT_FOUND));
    }

    @GetMapping(path = "/name/{name}")
    @Operation(summary = "Search schools by name (paginated)", description = "Searches for schools whose name contains the specified string.")
    @ApiResponse(responseCode = "200", description = "Search results retrieved")
    public Page<SchoolDTO> getSchoolByName(
        @Parameter(description = "Name to search for") @PathVariable String name,
        @ParameterObject Pageable pageable) {
        SORTABLE.check(pageable);
        return this.schoolService
                .getSchoolByName(name, pageable)
                .map(school -> {
                    SchoolDTO dto = schoolMapper.toDTO(school);
                    dto.setAverageRate(schoolRateService.getAverageNoteBySchoolId(school.getId()));
                    return dto;
                });
    }

    @GetMapping(path = "/address/{city}")
    @Operation(summary = "Search schools by city (paginated)", description = "Retrieves a list of schools located in the specified city.")
    @ApiResponse(responseCode = "200", description = "List of schools in the city retrieved")
    public Page<SchoolDTO> getSchoolByCity(
        @Parameter(description = "City to search for") @PathVariable String city,
        @ParameterObject Pageable pageable){
        SORTABLE.check(pageable);
        return this.schoolService.findSchoolByCity(city, pageable)
                .map(school -> {
                    SchoolDTO dto = schoolMapper.toDTO(school);
                    dto.setAverageRate(schoolRateService.getAverageNoteBySchoolId(school.getId()));
                    return dto;
                });
    }

    @GetMapping(path = "/address/country/{country}")
    @Operation(summary = "Search schools by country (paginated)", description = "Retrieves a list of schools located in the specified country.")
    @ApiResponse(responseCode = "200", description = "List of schools in the country retrieved")
    public Page<SchoolDTO> getSchoolByCountry(
        @Parameter(description = "Country to search for") @PathVariable String country,
        @ParameterObject Pageable pageable){
        SORTABLE.check(pageable);
        return this.schoolService.findSchoolByCountry(country, pageable)
                .map(school -> {
                    SchoolDTO dto = schoolMapper.toDTO(school);
                    dto.setAverageRate(schoolRateService.getAverageNoteBySchoolId(school.getId()));
                    return dto;
                });
    }

    @GetMapping(path = "/cities")
    @Operation(summary = "List distinct cities in the school catalogue",
               description = "Returns distinct non-blank school cities deduplicated case- and accent-insensitively, preferring accented spellings.")
    @ApiResponse(responseCode = "200", description = "Distinct catalogue cities retrieved")
    public List<String> getCatalogueCities() {
        return schoolService.getCatalogueCities();
    }

    @GetMapping(path = "/search")
    @Operation(summary = "Search schools by name, city, country, tag, status and/or program name (paginated)",
               description = "Allows complex filtering of schools by their location, classification, and offered programs.")
    @ApiResponse(responseCode = "200", description = "Search results retrieved")
    @ApiResponse(responseCode = "400", description = "Unknown status or sort property")
    public Page<SchoolDTO> searchSchools(
        @Parameter(description = "City to filter by") @RequestParam(required = false) String city,
        @Parameter(description = "Country to filter by") @RequestParam(required = false) String country,
        @Parameter(description = "Tag to filter by (e.g., PUBLIC, PRIVATE, GRANDE_ECOLE)") @RequestParam(required = false) String tag,
        @Parameter(description = "Program name to filter by (partial match)") @RequestParam(required = false) String program,
        @Parameter(description = "School name to filter by (partial match)") @RequestParam(required = false) String name,
        @Parameter(description = "School status") @RequestParam(required = false) SchoolService.CatalogueStatus status,
        @ParameterObject Pageable pageable) {
        SORTABLE.check(pageable);

        var criteria = new SchoolService.SearchCriteria(city, country, program, tag, name, status);
        return this.schoolService.searchSchools(criteria, pageable)
                .map(school -> {
                    SchoolDTO dto = schoolMapper.toDTO(school);
                    dto.setAverageRate(schoolRateService.getAverageNoteBySchoolId(school.getId()));
                    return dto;
                });
    }

    @PutMapping(path = "/{id}")
    @Operation(summary = "Update a school by ID", description = "Performs a full update of an existing school's information.")
    @ApiResponse(responseCode = "200", description = "School updated successfully")
    @ApiResponse(responseCode = "404", description = "School not found")
    public ResponseEntity<SchoolDTO> update(
        @RequestBody @Validated SchoolDTO newSchoolDTO,
        @Parameter(description = "ID of the school to update") @PathVariable int id) {
        try (var ignored = mediaWriteGate.enterWrite()) {
            School updates = schoolMapper.toEntity(newSchoolDTO);
            School saved = schoolService.patch(id, updates);
            SchoolDTO dto = schoolMapper.toDTO(saved);
            dto.setAverageRate(schoolRateService.getAverageNoteBySchoolId(saved.getId()));
            return ResponseEntity.ok(dto);
        }
    }

    @PatchMapping(path = "/{id}")
    @Operation(summary = "Partially update a school by ID", description = "Updates only the specific fields provided for a school.")
    @ApiResponse(responseCode = "200", description = "School patched successfully")
    @ApiResponse(responseCode = "404", description = "School not found")
    public ResponseEntity<SchoolDTO> patch(
        @RequestBody @Validated SchoolDTO schoolDTO,
        @Parameter(description = "ID of the school to patch") @PathVariable int id) {
        try (var ignored = mediaWriteGate.enterWrite()) {
            School updates = schoolMapper.toEntity(schoolDTO);
            School saved = schoolService.patch(id, updates);
            SchoolDTO dto = schoolMapper.toDTO(saved);
            dto.setAverageRate(schoolRateService.getAverageNoteBySchoolId(saved.getId()));
            return ResponseEntity.ok(dto);
        }
    }

    @DeleteMapping(path = "/{id}")
    @Operation(summary = "Delete a school by ID", description = "Removes a school from the platform.")
    @ApiResponse(responseCode = "200", description = "School deleted successfully")
    @ApiResponse(responseCode = "404", description = "School not found")
    public ResponseEntity<SchoolDTO> delete(
            @Parameter(description = "ID of the school to delete") @PathVariable int id) {
        try (var ignored = mediaWriteGate.enterWrite()) {
            return this.schoolService.getSchoolById(id).map(toDelete -> {
                // Map to DTO BEFORE deleting: the entity's lazy collections cannot be
                // resolved once it has been removed from the session.
                SchoolDTO dto = schoolMapper.toDTO(toDelete);
                this.schoolService.delete(toDelete.getId());
                return new ResponseEntity<>(dto, HttpStatus.OK);
            }).orElse(new ResponseEntity<>(HttpStatus.NOT_FOUND));
        }
    }
}

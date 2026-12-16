package com.bowe.meetstudent.controllers;

import com.bowe.meetstudent.dto.AccreditationDTO;
import com.bowe.meetstudent.entities.Accreditation;
import com.bowe.meetstudent.exceptions.ResourceNotFoundException;
import com.bowe.meetstudent.mappers.implementations.AccreditationMapper;
import com.bowe.meetstudent.services.AccreditationService;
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

@RestController
@RequiredArgsConstructor
@RequestMapping(path = "/api/v1/accreditations")
@Tag(name = "08. Accreditations", description = "Endpoints for managing global accreditations (e.g., AACSB, EQUIS)")
public class AccreditationController {

    private static final SortAllowlist SORTABLE = SortAllowlist.of(Accreditation.class, "id", "name", "code");

    private final AccreditationService accreditationService;
    private final AccreditationMapper accreditationMapper;
    private final ModelMapper modelMapper;

    @PostMapping
    @Operation(summary = "Create a new accreditation", description = "Adds a new accreditation type to the system.")
    @ApiResponse(responseCode = "201", description = "Accreditation created successfully")
    @ApiResponse(responseCode = "400", description = "Invalid input data")
    @ApiResponse(responseCode = "409", description = "Accreditation code already exists")
    public ResponseEntity<AccreditationDTO> create(@RequestBody @Validated({Default.class, OnCreate.class}) AccreditationDTO accreditationDTO) {
        Accreditation accreditation = accreditationMapper.toEntity(accreditationDTO);
        accreditation.setId(null);
        Accreditation saved = accreditationService.save(accreditation);
        return new ResponseEntity<>(accreditationMapper.toDTO(saved), HttpStatus.CREATED);
    }

    @GetMapping
    @Operation(summary = "Get all accreditations (paginated)", description = "Retrieves a paginated list of all available accreditations. Without ?sort= results are ordered by name, then id; an explicit ?sort= on id, name or code replaces that order and any other property answers 400.")
    @ApiResponse(responseCode = "200", description = "List of accreditations retrieved")
    public Page<AccreditationDTO> getAccreditations(@ParameterObject @SortDefault(sort = {"name", "id"}) Pageable pageable) {
        SORTABLE.check(pageable);
        return accreditationService.findAll(pageable).map(accreditationMapper::toDTO);
    }

    @GetMapping(path = "/{id}")
    @Operation(summary = "Get an accreditation by ID", description = "Retrieves details of a specific accreditation using its unique ID.")
    @ApiResponse(responseCode = "200", description = "Accreditation found")
    @ApiResponse(responseCode = "404", description = "Accreditation not found")
    public ResponseEntity<AccreditationDTO> getAccreditationById(
            @Parameter(description = "ID of the accreditation to retrieve") @PathVariable int id) {
        return accreditationService.findById(id)
                .map(acc -> new ResponseEntity<>(accreditationMapper.toDTO(acc), HttpStatus.OK))
                .orElseThrow(() -> new ResourceNotFoundException("Accreditation not found"));
    }

    @GetMapping(path = "/name/{name}")
    @Operation(summary = "Search accreditations by name (paginated)", description = "Searches for accreditations whose name contains the given string. Without ?sort= results are ordered by name, then id; an explicit ?sort= on id, name or code replaces that order and any other property answers 400.")
    @ApiResponse(responseCode = "200", description = "Search results retrieved")
    public Page<AccreditationDTO> getAccreditationByName(
            @Parameter(description = "Name to search for") @PathVariable String name,
            @ParameterObject @SortDefault(sort = {"name", "id"}) Pageable pageable) {
        SORTABLE.check(pageable);
        return accreditationService.findByName(name, pageable).map(accreditationMapper::toDTO);
    }

    @PutMapping(path = "/{id}")
    @Operation(summary = "Update an accreditation by ID", description = "Performs a full update of an existing accreditation.")
    @ApiResponse(responseCode = "200", description = "Accreditation updated successfully")
    @ApiResponse(responseCode = "404", description = "Accreditation not found")
    @ApiResponse(responseCode = "409", description = "Accreditation code already exists")
    public ResponseEntity<AccreditationDTO> update(
            @RequestBody @Validated AccreditationDTO newAccDTO,
            @Parameter(description = "ID of the accreditation to update") @PathVariable int id) {
        
        Optional<Accreditation> existingOpt = accreditationService.findById(id);
        if (existingOpt.isEmpty()) {
            throw new ResourceNotFoundException("Accreditation not found");
        }

        Accreditation mappedUpdate = accreditationMapper.toEntity(newAccDTO);
        mappedUpdate.setId(id);

        return new ResponseEntity<>(accreditationMapper.toDTO(accreditationService.save(mappedUpdate)), HttpStatus.OK);
    }

    @PatchMapping(path = "/{id}")
    @Operation(summary = "Partially update an accreditation by ID", description = "Updates only the provided fields of an existing accreditation.")
    @ApiResponse(responseCode = "200", description = "Accreditation patched successfully")
    @ApiResponse(responseCode = "404", description = "Accreditation not found")
    @ApiResponse(responseCode = "409", description = "Accreditation code already exists")
    public ResponseEntity<AccreditationDTO> patch(
            @RequestBody @Validated AccreditationDTO accDTO,
            @Parameter(description = "ID of the accreditation to patch") @PathVariable int id) {
        
        Optional<Accreditation> existingOpt = accreditationService.findById(id);
        if (existingOpt.isEmpty()) {
            throw new ResourceNotFoundException("Accreditation not found");
        }

        Accreditation existingAcc = existingOpt.get();
        accDTO.setId(id);
        modelMapper.map(accDTO, existingAcc);

        return new ResponseEntity<>(accreditationMapper.toDTO(accreditationService.save(existingAcc)), HttpStatus.OK);
    }

    @DeleteMapping(path = "/{id}")
    @Operation(summary = "Delete an accreditation by ID", description = "Removes an accreditation from the system.")
    @ApiResponse(responseCode = "200", description = "Accreditation deleted successfully")
    @ApiResponse(responseCode = "404", description = "Accreditation not found")
    @ApiResponse(responseCode = "409", description = "Accreditation is still linked to programs")
    public ResponseEntity<AccreditationDTO> delete(@Parameter(description = "ID of the accreditation to delete") @PathVariable int id) {
        return accreditationService.findById(id).map(toDelete -> {
            accreditationService.delete(toDelete.getId());
            return new ResponseEntity<>(accreditationMapper.toDTO(toDelete), HttpStatus.OK);
        }).orElseThrow(() -> new ResourceNotFoundException("Accreditation not found"));
    }
}

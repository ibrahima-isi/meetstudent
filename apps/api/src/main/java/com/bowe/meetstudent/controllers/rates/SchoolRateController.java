package com.bowe.meetstudent.controllers.rates;

import com.bowe.meetstudent.dto.SchoolRateDTO;
import com.bowe.meetstudent.entities.rates.SchoolRate;
import com.bowe.meetstudent.exceptions.ResourceNotFoundException;
import com.bowe.meetstudent.mappers.Mapper;
import com.bowe.meetstudent.security.UserPrincipal;
import com.bowe.meetstudent.services.RateService;
import com.bowe.meetstudent.services.SchoolRateService;
import com.bowe.meetstudent.services.SchoolService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springdoc.core.annotations.ParameterObject;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/v1/school-rates")
@Tag(name = "09. School Rates", description = "Endpoints for managing the school ratings and reviews")
public class SchoolRateController {

    private final SchoolRateService service;
    private final Mapper<SchoolRate, SchoolRateDTO> mapper;
    private final SchoolService schoolService;
    private final RateService ratings;

    @PostMapping
    @Operation(summary = "Rate a school", description = "Allows students or experts to post a rating and comment for a school.")
    @PreAuthorize("hasRole('EXPERT') or hasRole('STUDENT')")
    public ResponseEntity<SchoolRateDTO> create(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestBody @Valid SchoolRateDTO dto) {
        var result = ratings.rateSchool(principal == null ? null : principal.getId(), dto);
        return ResponseEntity.status(result.created() ? HttpStatus.CREATED : HttpStatus.OK)
                .body(mapper.toDTO(result.rate()));
    }

    @GetMapping
    @Operation(summary = "Get all school ratings (paginated)", description = "Retrieves a paginated list of all school ratings. Default sort: newest first.")
    public Page<SchoolRateDTO> getAll(
            @Parameter(description = "Sort: 'newest', 'oldest', 'highest', 'lowest'") @RequestParam(required = false) String sort,
            @ParameterObject Pageable pageable) {
        
        Pageable sortedPageable = applySorting(pageable, sort);
        return service.findAll(sortedPageable).map(mapper::toDTO);
    }

    @GetMapping("/school/{id}")
    @Operation(summary = "Get all ratings for a specific school", description = "Retrieves a list of all ratings for a school. Default sort: newest first.")
    public ResponseEntity<List<SchoolRateDTO>> getRatesBySchool(
            @PathVariable Integer id,
            @Parameter(description = "Sort: 'newest', 'oldest', 'highest', 'lowest'") @RequestParam(required = false) String sort) {
        
        if (!schoolService.exists(id)) throw new ResourceNotFoundException("School not found");
        
        Sort sorting = getSort(sort);
        List<SchoolRateDTO> rates = service.findBySchoolId(id, sorting)
                .stream()
                .map(mapper::toDTO)
                .toList();
        return ResponseEntity.ok(rates);
    }

    @GetMapping("/{id}")
    public ResponseEntity<SchoolRateDTO> getById(@PathVariable Integer id) {
        return service.findById(id)
                .map(rate -> ResponseEntity.ok(mapper.toDTO(rate)))
                .orElseThrow(() -> new ResourceNotFoundException("School rating not found"));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Void> delete(@PathVariable Integer id) {
        service.delete(id);
        return ResponseEntity.noContent().build();
    }

    private Pageable applySorting(Pageable pageable, String sort) {
        return PageRequest.of(pageable.getPageNumber(), pageable.getPageSize(), getSort(sort));
    }

    private Sort getSort(String sort) {
        if ("highest".equalsIgnoreCase(sort)) return Sort.by(Sort.Direction.DESC, "note");
        if ("lowest".equalsIgnoreCase(sort)) return Sort.by(Sort.Direction.ASC, "note");
        if ("oldest".equalsIgnoreCase(sort)) return Sort.by(Sort.Direction.ASC, "createdAt");
        return Sort.by(Sort.Direction.DESC, "createdAt"); // default newest
    }
}

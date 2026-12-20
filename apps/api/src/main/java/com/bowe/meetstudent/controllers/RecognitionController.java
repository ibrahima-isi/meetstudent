package com.bowe.meetstudent.controllers;

import com.bowe.meetstudent.dto.RecognitionDTO;
import com.bowe.meetstudent.mappers.implementations.RecognitionMapper;
import com.bowe.meetstudent.services.RecognitionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springdoc.core.annotations.ParameterObject;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/v1")
@Tag(name = "Catalogue recognitions")
public class RecognitionController {
    private final RecognitionService recognitions;
    private final RecognitionMapper mapper;

    @Operation(summary = "List sourced institutional decisions and individual program recognitions")
    @ApiResponse(responseCode = "404", description = "School not found")
    @GetMapping("/schools/{id}/recognitions")
    public Page<RecognitionDTO> school(@PathVariable int id, @ParameterObject Pageable pageable) {
        return recognitions.forSchool(id, pageable).map(mapper::toDTO);
    }

    @Operation(summary = "List sourced decisions covering this specific program")
    @ApiResponse(responseCode = "404", description = "Program not found")
    @GetMapping("/programs/{id}/recognitions")
    public Page<RecognitionDTO> program(@PathVariable int id, @ParameterObject Pageable pageable) {
        return recognitions.forProgram(id, pageable).map(mapper::toDTO);
    }
}

package com.bowe.meetstudent.controllers;

import com.bowe.meetstudent.dto.RecognitionDTO;
import com.bowe.meetstudent.services.RecognitionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/v1")
@Tag(name = "Catalogue recognitions")
public class RecognitionController {
    private final RecognitionService recognitions;

    @Operation(summary = "List sourced institutional decisions and individual program recognitions")
    @ApiResponse(responseCode = "404", description = "School not found")
    @GetMapping("/schools/{id}/recognitions")
    public List<RecognitionDTO> school(@PathVariable int id) {
        return recognitions.forSchool(id);
    }

    @Operation(summary = "List sourced decisions covering this specific program")
    @ApiResponse(responseCode = "404", description = "Program not found")
    @GetMapping("/programs/{id}/recognitions")
    public List<RecognitionDTO> program(@PathVariable int id) {
        return recognitions.forProgram(id);
    }
}

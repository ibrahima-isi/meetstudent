package com.bowe.meetstudent.dto;

import com.bowe.meetstudent.dto.validation.OnCreate;
import com.bowe.meetstudent.dto.validation.StrictIntegerDeserializer;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import lombok.*;
import lombok.experimental.SuperBuilder;

@EqualsAndHashCode(callSuper = true)
@Data
@AllArgsConstructor
@NoArgsConstructor
@SuperBuilder
public class CourseDTO extends BaseDTO {
    @Size(max = 1000, message = "description must be at most 1000 characters")
    @Pattern(regexp = "[^\\p{Cc}&&[^\\t\\r\\n]]*", message = "description must not contain control characters")
    private String description;

    @NotNull(groups = OnCreate.class, message = "durationHours is required")
    @Positive(message = "durationHours must be a positive integer")
    @JsonDeserialize(using = StrictIntegerDeserializer.class)
    private Integer durationHours;

    @NotNull(groups = OnCreate.class, message = "semester is required")
    @Positive(message = "semester must be a positive integer")
    @JsonDeserialize(using = StrictIntegerDeserializer.class)
    private Integer semester;

    private Integer photoMediaId;
    private MediaDTO photo;
    private Integer programId;
    private String programName;
    private Double averageRate;
}

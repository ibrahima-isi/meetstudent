package com.bowe.meetstudent.dto;

import com.bowe.meetstudent.entities.embedded.Address;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.*;
import lombok.experimental.SuperBuilder;

import java.util.ArrayList;
import java.util.List;

@EqualsAndHashCode(callSuper = true)
@Data
@AllArgsConstructor
@NoArgsConstructor
@SuperBuilder
public class SchoolDTO extends BaseDTO {

    @Valid
    private Address address;

    @Size(max = 2000, message = "description must be at most 2000 characters")
    @Pattern(regexp = "[^\\p{Cc}&&[^\\t\\r\\n]]*", message = "description contains forbidden characters")
    private String description;
    // input: ids of already-uploaded media
    private Integer logoMediaId;
    private Integer coverMediaId;
    // output: resolved media objects (with publicUrl)
    private MediaDTO logo;
    private MediaDTO cover;
    private Double averageRate;

    @JsonProperty(access = JsonProperty.Access.READ_ONLY)
    private String catalogueSourceUrl;
    private List<TagDTO> tags;

    @Valid
    private List<ProgramDTO> programs;

}

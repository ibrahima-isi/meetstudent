package com.bowe.meetstudent.dto;

import com.bowe.meetstudent.exceptions.FieldValidationException;
import com.fasterxml.jackson.annotation.JsonProperty;

public class SchoolUpdateDTO extends SchoolDTO {

    @JsonProperty("removeLogo")
    private boolean removeLogo;

    @JsonProperty("removeCover")
    private boolean removeCover;

    @JsonProperty("expectedLogoMediaId")
    private Integer expectedLogoMediaId;

    @JsonProperty("expectedCoverMediaId")
    private Integer expectedCoverMediaId;

    public Integer logoIdToRemove() {
        return removalId(removeLogo, expectedLogoMediaId, "expectedLogoMediaId");
    }

    public Integer coverIdToRemove() {
        return removalId(removeCover, expectedCoverMediaId, "expectedCoverMediaId");
    }

    private static Integer removalId(boolean remove, Integer expectedId, String field) {
        if (remove && expectedId == null) {
            throw new FieldValidationException(field, "Provide the ID of the image to remove");
        }
        return remove ? expectedId : null;
    }
}

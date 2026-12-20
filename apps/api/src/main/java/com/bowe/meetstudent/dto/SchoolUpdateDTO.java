package com.bowe.meetstudent.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

public class SchoolUpdateDTO extends SchoolDTO {

    @JsonProperty("removeLogo")
    private boolean removeLogo;

    @JsonProperty("removeCover")
    private boolean removeCover;

    public boolean removeLogo() {
        return removeLogo;
    }

    public boolean removeCover() {
        return removeCover;
    }
}

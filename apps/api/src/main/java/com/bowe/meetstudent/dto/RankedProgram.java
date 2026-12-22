package com.bowe.meetstudent.dto;

import com.bowe.meetstudent.entities.Program;

public record RankedProgram(Program program, long reviewCount, Double averageRate) {}

package com.bowe.meetstudent.exceptions;

/** The request conflicts with the current state of the resource. Mapped to HTTP 409. */
public class ConflictException extends RuntimeException {
    public static final String IMAGE_ALREADY_ATTACHED = "This image is already attached to another entity";

    public ConflictException(String message) {
        super(message);
    }
}

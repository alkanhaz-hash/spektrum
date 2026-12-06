---
name: Firebase emulator Java version
description: Java runtime requirements for Firebase CLI emulator tests in this Replit environment.
---

Firebase CLI 15 emulator tests require JDK 21 or newer. The `java-graalvm22.3` language module reports Java 19 here and cannot start the emulators; use the `jdk21` system dependency instead.

**Why:** The Firestore emulator failed before test execution with Java 19, then the same emulator suite passed with Java 21.

**How to apply:** Check `java -version` before `firebase emulators:exec`. Keep the JDK 21 system dependency when running these emulator tests; do not assume the GraalVM module provides a compatible runtime.

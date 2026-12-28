# Scenarios for the block on files another agent holds: what counts as the same file, and what happens when the check itself fails.
# Each scenario has a test with the same name in test/guard.test.mjs.

Feature: A held file is the same file however its path is written
  Scenario: A path that goes out and back in with ".." is blocked
    Given agent A holds "src/auth/**"
    When agent B edits "<project>/src/x/../auth/a.ts"
    Then the edit is refused

  Scenario: A path that starts with "./" is blocked
    When agent B edits "./src/auth/a.ts"
    Then the edit is refused

  Scenario: A path written with backslashes is blocked
    When agent B edits "src\auth\a.ts"
    Then the edit is refused

  Scenario: A path in other capital letters is blocked
    When agent B edits "SRC/Auth/A.ts"
    Then the edit is refused

  Scenario: A path that reaches the file through a symbolic link is blocked
    Given a link "shortcut" in the project that points to "src/auth"
    When agent B edits "shortcut/a.ts", or the same file through a link to the project from outside it
    Then the edit is refused

  Scenario: A new file in a held folder is blocked
    When agent B writes "src/auth/new/deep/file.ts", which does not exist yet
    Then the edit is refused

  Scenario: A held path applies in a worktree of the project
    Given agent B works in a worktree of the same project
    When agent B edits "src/auth/a.ts" there
    Then the edit is refused

  Scenario: A file nobody holds can be edited
    When agent B edits "src/billing/b.ts"
    Then the edit goes ahead

  Scenario: The holder edits its own files
    When agent A edits "src/auth/a.ts"
    Then the edit goes ahead

  Scenario: A file outside the project is not the channel's to decide
    When agent B edits a file in another folder
    Then the block does not apply

  Scenario: A path that cannot be worked out is refused
    When agent B edits a path that is empty, or whose folder cannot be read
    Then the edit is refused and the reason says the check could not be done

  Scenario: A file another agent is changing right now in the same folder is blocked
    Given agent C is editing "src/billing/b.ts" in this same folder during its turn
    When agent B edits it
    Then the edit is refused

Feature: A check that fails refuses the edit
  Scenario: Claude Code is refused when the check throws
    Given the check for held files fails with an error
    When Claude Code is about to edit a file
    Then the edit is denied and the reason says the check failed

  Scenario: Antigravity is refused when the check throws
    Given the check for held files fails with an error
    When Antigravity asks to edit a file
    Then the request is rejected without asking the person

Feature: Agents coordinate edits in a shared project
  Scenario: Claude Code can edit checkout only after Codex releases it
    Given Codex has claimed "checkout.ts" in the project
    When Claude Code tries to edit "checkout.ts"
    Then the edit is denied and names Codex as the holder
    And Codex can edit "checkout.ts" while Claude Code works on "login.ts"
    And Claude Code can edit "checkout.ts" after Codex releases it

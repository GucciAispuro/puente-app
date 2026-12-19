# Scenarios for stopping Codex before it changes a file another agent holds.
# Each scenario has a test with the same name in test/codex-guard.test.mjs.
# The tests run the real Codex against a local stand-in for its model: no account, no quota.

Feature: Codex asks Puente before it changes a file
  Scenario: Codex in workspace-write cannot edit, create, delete or move a file another agent holds
    Given agent A holds "src/auth/**" and agent B runs on Codex in workspace-write
    When B's model edits, creates, deletes and moves a file there, and patches several files with one held among them
    Then no file changes, the model is told why each time, and the board shows the block

  Scenario: Codex in danger-full-access cannot edit, create, delete or move a file another agent holds
    Given the same with agent B in danger-full-access
    Then the same

  Scenario: Codex edits a file nobody holds, and a held one once it is released
    When B edits a free file, then a held one, then the same after A's claim is released
    Then the first and the third change the file and the second does not

  Scenario: A hook that came with a repository is not run, and the person's own trusted hook still is
    Given the project carries a .codex/hooks.json and the person has a hook of their own that they trusted
    When B's Codex runs a tool
    Then the repository's hook does not run and the person's does

Feature: Whatever goes wrong with the check is a no
  Scenario: The hook lets a change through only on a clear yes
    When Puente answers the hook with allow: true
    Then the hook ends with code 0 and prints nothing

  Scenario: The hook says no the way Codex reads it, with the reason
    When Puente answers with allow: false and a reason
    Then the hook prints a PreToolUse deny that carries the reason

  Scenario: The hook refuses when the server or the hook itself fails
    When the address is missing or not on this machine, nobody listens, the answer is an error, not JSON, neither yes nor no, or never comes, or Codex's input cannot be read
    Then the hook ends with code 2 and the reason on stderr

  Scenario: A failing hook stops the change in Codex itself
    Given the real Codex with the hook pointed at nobody
    When its model writes a file
    Then the file is not written and the model is told the check could not be made

Feature: Puente does not show a block that is not there
  Scenario: Puente passes its hook as trusted only when Codex itself lists it so
    When Codex lists the hook as trusted after being given its key and hash
    Then Puente passes exactly that trust, as a table, and no switch that trusts every hook
    But when Codex lists it as untrusted, disabled or not at all, or cannot answer, Puente says this Codex is not guarded

  Scenario: A Codex that cannot be blocked is said so on the agent, and its changes are still reported afterwards
    Given a Codex that cannot answer how it sees its hooks
    When B changes a held file
    Then the agent is marked as not blocked with the reason, a note says so in its conversation, and the board reports the change afterwards

  Scenario: A task Claude Code hands to Codex is stopped the same way, in the name of the agent that asked
    Given Claude Code agent C hands Codex a task that may edit
    When that Codex changes a held file, then a free one
    Then the first is refused as C would be and the second is recorded for C

  Scenario: The question the hook asks needs the token, and a call that names no file is not refused
    When the question arrives without the token, by another method, or malformed
    Then it is refused
    And a tool that names no file is allowed, and every header of a patch counts as a file it touches

# Scenarios for commands: one that plainly writes to a file another agent holds is refused; one that only reads is not.
# Each scenario has a test with the same name in test/commands.test.mjs.
# This reads a command the way a person would at a glance. It is not a shell: see the last scenario of the first feature.

Feature: A command that plainly writes to a held path is refused
  Scenario: A redirection into a held file is refused
    Given agent A holds "src/auth/**"
    When agent B runs "echo hi > src/auth/a.ts", or appends, or redirects errors there
    Then the command is refused, and the same into a free file is not

  Scenario: tee and sed -i on a held file are refused
    When B runs "tee" or "sed -i" on a held file
    Then the command is refused, and "sed" without -i is not

  Scenario: rm, mv and cp onto a held path are refused
    When B removes a held file or a folder with one inside, moves one away, or moves or copies something onto one
    Then the command is refused, and copying a held file somewhere else is not

  Scenario: git checkout and git restore of a held path are refused
    When B runs "git checkout" or "git restore" of a held path, or "git reset --hard", "git clean" or "git stash"
    Then the command is refused, and switching branch is not

  Scenario: A patch inside a command is read like a patch
    When B hands apply_patch a patch inside a command
    Then the files its headers name are what counts

  Scenario: A command that only reads is not refused
    When B runs cat, grep, git diff, git log or ls on a held file
    Then the command goes ahead

  Scenario: A cd, a nested shell and words in front of the command are followed
    When the command changes folder first, runs through "bash -lc", or starts with sudo, env or an assignment
    Then the path it writes to is worked out from there

  Scenario: What a shell would have to work out is not guessed at
    When the path is a variable, a substitution, the home folder, or is written by a script or another program
    Then nothing is refused
    And a wildcard is refused only when files directly in its folder are held

  Scenario: The holder's own commands, and commands outside the project, go ahead
    When agent A runs the same commands, or B runs them on another folder
    Then they go ahead

  Scenario: shellWords keeps quotes together and tells operators apart
    When a command line is split
    Then quoted text stays one word and separators and redirections are told from words

Feature: The three engines ask before a command
  Scenario: Claude Code is refused a command that writes to a held file
    When Claude Code is about to run such a command
    Then its PreToolUse hook denies it with the reason, and a check that throws denies it too

  Scenario: The command of a tool call is read in the forms the engines hand it
    When the command arrives as a line, as the arguments of a shell, or as a list of words
    Then it is read as the same command

  Scenario: Codex is refused a command that writes to a held file
    Given the real Codex without a sandbox, against a stand-in for its model
    When its model runs "echo changed > src/auth/a.ts"
    Then the file is unchanged, the model is told why, and the board shows the block

  Scenario: Antigravity is refused a command that writes to a held file, even without permissions
    Given agent B on Antigravity in "Bypass permissions"
    When it asks to run such a command
    Then it is turned down, and a command that writes to a free file runs

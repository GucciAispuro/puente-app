# Scenarios for stopping Antigravity before it changes a file another agent holds, in every mode that lets it edit.
# Each scenario has a test with the same name in test/antigravity-guard.test.mjs.
# The tests run a real Puente against a stand-in for the Antigravity CLI that speaks its protocol: no account, no quota.

Feature: Antigravity asks before every edit, whatever mode the person chose
  Scenario: Antigravity in accept-edits cannot edit, create, delete or move a file another agent holds
    Given agent A holds "src/auth/**" and agent B runs on Antigravity in "Accept edits"
    When B edits, creates, deletes and moves a file there, and edits several files with one held among them
    Then no file changes, each is turned down without a card for the person, and the board shows the block
    And the session itself runs in the mode that asks

  Scenario: Antigravity in auto cannot edit, create, delete or move a file another agent holds
    Given the same with agent B in "Automatic"
    Then the same

  Scenario: Antigravity in bypass cannot edit, create, delete or move a file another agent holds
    Given the same with agent B in "Bypass permissions"
    Then the same

  Scenario: Antigravity in the mode that asks is turned down before the person is asked
    Given agent B in "Ask permission"
    When B edits a held file
    Then it is turned down and no card is shown

  Scenario: Antigravity edits a held file once it is released
    When B edits a held file, and again after A's claim is released
    Then the first leaves the file as it was and the second changes it

Feature: What each mode answers for the person
  Scenario: Accept edits and Automatic approve an edit inside the project and show a card for a command
    When B edits a free file and then runs a command
    Then the edit goes through on its own and the command waits for the person

  Scenario: Accept edits shows a card for an edit outside the project
    When B edits a file in another folder
    Then a card is shown and the file is not written until the person says so

  Scenario: Bypass approves edits and commands, and still asks about an edit that names no file
    When B edits a free file, runs a command, and makes an edit that names no file
    Then the first two go through and the last one waits for the person

Feature: Puente does not show a block that is not there
  Scenario: An edit the CLI's own rules let through without asking is reported afterwards
    Given Antigravity's own permission rules let an edit through without asking
    When B changes a held file that way
    Then the agent is marked as not blocked with the reason, a note says so, and the board reports the change

Feature: Claiming files
  Scenario: Antigravity is given the channel tools when it accepts MCP servers over HTTP
    Given an Antigravity that says it accepts MCP servers over HTTP
    When a session is opened
    Then it is given Puente's server, on this machine, with claim, release, channel_post and channel_read, and no other tool

  Scenario: An Antigravity that does not say it accepts MCP servers over HTTP is given none, and says so once
    When a session is opened
    Then no server is passed and a note says the agent cannot claim files itself

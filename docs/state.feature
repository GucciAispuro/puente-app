# Scenarios for the files Puente keeps its state in: a damaged one is never taken for an empty one.
# Each scenario has a test with the same name in test/state.test.mjs.

Feature: A damaged state file does not erase the projects
  Scenario: A truncated state file with a good copy is recovered from the copy
    Given state.json is cut short and state.json.bak holds a project
    When Puente starts and later saves
    Then the project is there, the damaged file is kept as state.json.corrupt-<date> and the interface says so

  Scenario: A truncated state file without a copy is kept and Puente starts empty
    Given state.json is cut short and there is no state.json.bak
    When Puente starts and later saves
    Then the damaged file is kept as state.json.corrupt-<date>, byte for byte, and the interface says so

  Scenario: No state file is a first start
    Given there is no state.json
    When Puente starts
    Then it starts empty and says nothing about damage

  Scenario: A state file its owner cannot read is made readable and used
    Given state.json exists with no permissions at all
    When Puente starts and later saves
    Then the project is there and nothing was set aside

  Scenario: A state file that cannot be read or repaired is kept and not written over
    Given state.json exists and reading it fails
    When it is read
    Then it is moved aside whole, or left in place and marked as not to be written over

  Scenario: Every save keeps the version it replaces
    Given Puente has saved its state
    When it saves again
    Then state.json.bak holds the earlier version

  Scenario: A state file that is valid JSON but not a state is treated as damaged
    Given state.json holds a list instead of the state
    When Puente starts
    Then it is kept aside and not used

Feature: A damaged channel file does not silently lose the claims
  Scenario: A damaged channel file with a good copy keeps its claims
    Given a project's channel file is cut short and its .bak holds a claim
    When the channel is read
    Then the claim is there and the interface says the file was recovered

  Scenario: A damaged channel file without a copy is kept and the loss is said
    Given a project's channel file is cut short and has no copy
    When the channel is read
    Then the damaged file is kept and the interface says that project's claims were lost

Feature: Puente's folder is for its owner only
  Scenario: A new home folder is created for the owner only
    When Puente starts for the first time
    Then ~/.puente is 700 and the files it writes are 600

  Scenario: A home folder left open by an earlier version is narrowed
    Given ~/.puente is 755 with files at 644
    When Puente starts
    Then the folder is 700 and its files are 600, and the worktrees are left as they were

# The scenarios below have their tests in test/store.test.mjs.
Feature: The saved state and the conversations
  Scenario: A first start has one workspace and saves for the owner only
    When Puente starts with no state
    Then there is a workspace, and saving writes state.json for the owner only

  Scenario: Saving is put off a moment and then happens once
    When the state is changed several times in a row
    Then one save follows, shortly after

  Scenario: A conversation is read back in order, with later lines replacing earlier ones
    Given items were appended and one of them updated
    When the conversation is read
    Then each item appears once, in the order it first appeared, as last written

  Scenario: A torn last line of a conversation is dropped
    Given the file ends in a line cut short
    When the conversation is read
    Then the whole lines before it are what comes back

  Scenario: A conversation can be rewritten and deleted
    When it is rewritten with fewer items, emptied, and then deleted
    Then the file holds exactly that, and then is gone

  Scenario: What went wrong with a file is kept for the person and told as it happens
    When a damaged file is reported
    Then the notice says what happened, where the original is and what Puente did, and whoever listens is told

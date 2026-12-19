# Scenarios for the project's channel on its own: claims, releases, notes and what an agent is told.
# Each scenario has a test with the same name in test/channel.test.mjs.

Feature: The project's channel
  Scenario: An agent claims paths and another is refused an overlapping claim
    When the channel is used that way
    Then it behaves as the scenario's name says, as its test spells out

  Scenario: A new claim replaces what the agent held, and a claim needs a description
    When the channel is used that way
    Then it behaves as the scenario's name says, as its test spells out

  Scenario: Releasing lets go, says who did it, and tells an agent that held nothing
    When the channel is used that way
    Then it behaves as the scenario's name says, as its test spells out

  Scenario: Notes are posted, kept short, and shown to the others once
    When the channel is used that way
    Then it behaves as the scenario's name says, as its test spells out

  Scenario: Only the last posts are kept and fewer are sent to the interface
    When the channel is used that way
    Then it behaves as the scenario's name says, as its test spells out

  Scenario: A stop is noted once, a collision every time, and both read plainly
    When the channel is used that way
    Then it behaves as the scenario's name says, as its test spells out

  Scenario: Posts and claims read plainly to an agent
    When the channel is used that way
    Then it behaves as the scenario's name says, as its test spells out

  Scenario: The note ahead of a turn says who holds what and what is new, and nothing when alone
    When the channel is used that way
    Then it behaves as the scenario's name says, as its test spells out

  Scenario: The channel tools answer in words an agent can act on
    When the channel is used that way
    Then it behaves as the scenario's name says, as its test spells out

  Scenario: An agent that is gone holds nothing, and a deleted project leaves no channel
    When the channel is used that way
    Then it behaves as the scenario's name says, as its test spells out

  Scenario: Every change is told to whoever listens, and only channels with something in them are sent
    When the channel is used that way
    Then it behaves as the scenario's name says, as its test spells out

  Scenario: A path is covered by a file, a folder or a pattern, without regard to case
    When the channel is used that way
    Then it behaves as the scenario's name says, as its test spells out

  Scenario: Two patterns that could name the same file overlap, whichever way round
    When the channel is used that way
    Then it behaves as the scenario's name says, as its test spells out

  Scenario: A path is read relative to the project, and null when it leaves it
    When the channel is used that way
    Then it behaves as the scenario's name says, as its test spells out

  Scenario: A channel that cannot be saved does not stop the agent, and the failure is not silent
    When the channel is used that way
    Then it behaves as the scenario's name says, as its test spells out


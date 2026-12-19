# Scenarios for signing in to Claude Code again from Puente, with one button.
# Each scenario has a test with the same name in test/claude-login.test.mjs.

Feature: Sign in to Claude Code again without a terminal
  Scenario: The status says the account is signed in and when the sign-in ends
    Given Claude Code answers that it is signed in until a date
    Then the status is "signedIn" with that date

  Scenario: The status says signed out when Claude Code says so
    Given Claude Code answers that it is not signed in
    Then the status is "signedOut"

  Scenario: A sign-in whose date has passed counts as expired
    Given Claude Code answers that it is signed in until a date in the past
    Then the status is "expired"

  Scenario: A machine without Claude Code says so
    Given Claude Code is not installed
    Then the status is not available and starting the sign-in is refused

  Scenario: Starting the sign-in gives the page to open
    When the sign-in is started
    Then it waits, with the address Claude Code printed

  Scenario: The right code finishes the sign-in
    Given a sign-in is waiting
    When the code from the page is given
    Then the sign-in is done and the status is "signedIn"

  Scenario: A wrong code fails with a reason and a new start gives a new page
    Given a sign-in is waiting
    When a code Claude Code does not accept is given
    Then the sign-in fails saying the code was not accepted
    And starting again waits with a page

  Scenario: A sign-in finished in the machine's own browser needs no code
    Given a sign-in is waiting
    When Claude Code finishes on its own
    Then the sign-in is done

  Scenario: A second start while one waits returns the same page
    Given a sign-in is waiting
    When the sign-in is started again from another device
    Then it answers with the same address and Claude Code ran once

  Scenario: A sign-in nobody finishes is closed after the limit
    Given a sign-in is waiting
    When the limit passes
    Then the sign-in fails saying it took too long and the process is gone

  Scenario: A code with a line break is refused
    Given a sign-in is waiting
    When a code with a line break is given
    Then it is refused and the sign-in keeps waiting

  Scenario: Cancelling closes the sign-in
    Given a sign-in is waiting
    When it is cancelled
    Then nothing waits and the process is gone

  Scenario: An authentication failure is recognised so the conversation can offer the button
    Given the messages Claude Code gives when its login has ended
    Then each is recognised, and an ordinary error is not

  Scenario: The sign-in works over the API of a running Puente
    Given a Puente whose Claude Code is a stand-in
    When the sign-in is started and the code is sent over HTTP
    Then the accounts answer says Claude Code is signed in

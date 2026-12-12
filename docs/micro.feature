# Scenarios for the AI Micro (a Codex Micro clone) connected to Puente.
# Each scenario has a test with the same name in test/micro/*.test.mjs.

Feature: The keyboard's protocol
  Scenario: A command goes out in the full form and ends with a line feed
    Given Puente wants to ask for "device.status"
    When it builds the message
    Then the JSON carries "method", "params" and "id" and ends in "\n"

  Scenario: A long message is split into 63-byte reports over USB
    Given a message of 150 bytes
    When it is built for USB
    Then 63-byte reports come out that start with 0x02 and their length

  Scenario: Over Bluetooth every report carries ID 6 in front
    When a message is built for Bluetooth
    Then every report is 64 bytes and starts with 0x06 0x02

  Scenario: Puente never sends commands outside the allowed list
    When something tries to send "sys.bootloader" or "fs.write"
    Then the send is rejected without touching the keyboard

  Scenario: Messages split across several reports are read
    Given the keyboard sends a reply in 3 reports
    When Puente receives them
    Then it builds a single JSON message

  Scenario: Messages ending in "\n" or in "\r\n" are accepted
    When lines arrive with either ending
    Then both are understood

Feature: A light per project
  Scenario: An agent waiting for permission wins over the others
    Given a project with one agent working and another waiting for permission
    Then the project's key is painted breathing amber

  Scenario: Order of urgency
    Then the order is: needs you, error, working, finished, idle

  Scenario: A project with no agents or a key with no project
    Then the key stays off

  Scenario: Only the keys that changed are repainted
    Given only the state of project 3 changed
    Then the lights message carries only key 3

  Scenario: On reconnect all of them are repainted
    When the keyboard reconnects
    Then the 6 keys are sent

Feature: Controls
  Scenario: A short press on a project key opens the project
    When I press and release AG02 in under 600 ms
    Then Puente opens project 3 on its most urgent agent

  Scenario: A long press on a project key creates an agent
    When I hold AG02 for 600 ms or more
    Then Puente creates a new agent in project 3

  Scenario: The joystick navigates
    When I push the joystick up, down, left or right
    Then I go to the previous agent, the next one, the inbox or the changes

  Scenario: The joystick fires once per push
    When I keep the joystick pushed
    Then the action happens only once until I release it

  Scenario: The knob changes the active agent's effort
    When I turn the knob to the right
    Then the effort goes up one level, never past the model's highest, and I see it on screen

  Scenario: The microphone key is held like the fn key
    When I hold the microphone key down
    Then the Mac sees the fn key held down until I release it

  Scenario: Pressing the knob sends the message
    Given I typed or dictated a message for the agent
    When I press the knob
    Then the message is sent, as with Enter

  Scenario: The two arrows open another agent
    When I press the key with the two arrows
    Then Puente creates a new agent in the active project and opens it

  Scenario: Assigning a project to a key from Puente
    When I pick "Key 3" in a project's menu
    Then key 3 opens that project, and no other key has it

Feature: Safety
  Scenario: Approve only what is on screen
    Given the Puente window is showing an agent with a single pending permission
    When I press approve
    Then it is approved that one time, never "always allow"

  Scenario: With no visible permission nothing is approved
    Given the window is not visible or the agent has 0 or 2 permissions
    When I press approve
    Then nothing happens

  Scenario: Questions are not answered with a key
    Given what is pending is a question (AskUserQuestion)
    When I press approve or deny
    Then nothing happens

  Scenario: The micro is off by default
    Given ~/.puente/micro.json does not exist or says enabled false
    Then Puente does not open the keyboard

  Scenario: An invalid configuration turns nothing on
    Given a micro.json with odd data
    Then Puente ignores it and says so in the log

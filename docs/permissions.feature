# Scenarios for who can approve what: only a person, in the interface.
# Each scenario has a test with the same name in test/permissions.test.mjs.

Feature: Another program cannot approve for the person
  Scenario: The MCP server offers no way to approve, answer or change a mode
    When its tools are listed
    Then they are list_projects, list_agents, start_agent, send_message and get_agent, and no other
    And calling any other name is refused

  Scenario: An agent waiting for the person takes no messages through MCP
    Given an agent that waits for a person to approve an edit
    When another program sends it "go ahead" through MCP
    Then the message is refused and the request still waits for the person

  Scenario: A message through MCP cannot run a slash command
    When another program sends "/permissions" through MCP
    Then it is refused

  Scenario: An agent that acts without asking takes no messages through MCP
    Given agents in bypassPermissions, auto, danger-full-access and the bypass of Antigravity
    When another program writes to each of them through MCP
    Then every message is refused and none of the agents starts

  Scenario: An agent started through MCP asks for permission, whatever the last one did
    Given the last agent of the project ran without permissions
    When another program starts an agent through MCP
    Then the new agent is in the mode that asks

  Scenario: The MCP server needs its own token and answers no web page
    When a request arrives without the token, with a wrong one, or with the Origin of another site
    Then it is refused

Feature: The mode without permissions is not inherited
  Scenario: A new agent never starts without permissions because the last one ran that way
    Given the last Claude Code agent ran in bypassPermissions, the last Codex agent in danger-full-access and the last Antigravity agent in bypass
    When a new agent of each kind is created
    Then they start in default, workspace-write and default

  Scenario: A new agent keeps a mode that still asks
    Given the last agents ran in acceptEdits, read-only and accept-edits
    When a new agent of each kind is created
    Then each starts in that same mode

  Scenario: A mode that is not one of the engine's is not accepted
    When the interface sets a Codex agent to bypassPermissions, or a Claude Code agent to danger-full-access
    Then the agent keeps the mode it had

Feature: A folder's own configuration runs only once the person trusts it
  Scenario: A folder that was added starts untrusted, and one from before stays trusted
    Given a project saved before Puente asked about trust
    When the person adds another folder
    Then the first is trusted and the second is not

  Scenario: Claude Code leaves out the configuration of a folder nobody trusted
    When a Claude Code agent starts in a folder that is not trusted
    Then it is started with the person's own configuration only
    And once the person trusts the folder, the next message starts it with the folder's too

  Scenario: Antigravity does not start in a folder nobody trusted
    When the person writes to an Antigravity agent in a folder that is not trusted
    Then no session is opened and the conversation says why
    And once the person trusts the folder, it works

  Scenario: Only the interface can trust a folder
    When another program tries to trust a folder through MCP
    Then it is refused and the folder stays untrusted

  Scenario: Looking at a folder does not run the program its git settings name
    Given a folder whose git settings name a program for every status
    When the person adds it
    Then its branch is shown and the program did not run

Feature: An answer cannot send data out by itself
  Scenario: The page loads images only from Puente itself
    When the interface is opened
    Then its policy allows images from this same address and no other

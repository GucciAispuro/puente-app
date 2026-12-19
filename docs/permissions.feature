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

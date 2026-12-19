# Scenarios for who may talk to Puente: the names it answers to and the pages it takes orders from.
# Each scenario has a test with the same name in test/access.test.mjs.

Feature: Puente answers only to its own names
  Scenario: A name from another tailnet is not this machine
    Given Tailscale says this machine is "mine.tail1234.ts.net"
    When a request arrives for "x.other-net.ts.net"
    Then it is refused with 403

  Scenario: This machine's own tailnet name and address are answered
    Given Tailscale says this machine is "mine.tail1234.ts.net" at 100.101.102.103
    When a request arrives for either of them
    Then it is answered

  Scenario: A tailnet address that is not this machine's is refused
    When a request arrives for 100.64.0.9
    Then it is refused with 403

  Scenario: Until Tailscale has said who this machine is, tailnet names are refused
    Given Tailscale is off
    When a request arrives for "mine.tail1234.ts.net"
    Then it is refused with 403

  Scenario: Tailscale turned on after Puente is recognised without a restart
    Given Puente started while Tailscale was off
    When Tailscale comes up as "mine.tail1234.ts.net" and a request arrives for that name
    Then it is answered

  Scenario: Localhost and 127.0.0.1 are answered on their own port
    When a request arrives for "localhost" or "127.0.0.1" with Puente's port
    Then it is answered

  Scenario: A host named in PUENTE_ALLOWED_HOSTS is answered
    Given PUENTE_ALLOWED_HOSTS lists "puente.example.test"
    When a request arrives for that name
    Then it is answered

Feature: Puente takes orders only from a page it served
  Scenario: A page from another tailnet cannot open the console's socket
    When a WebSocket for /ws arrives with Origin "https://x.other-net.ts.net"
    Then it is refused with 403

  Scenario: A page from another tailnet cannot open the screen's socket
    When a WebSocket for /vnc arrives with Origin "https://x.other-net.ts.net"
    Then it is refused with 403

  Scenario: A page from another tailnet cannot send a command
    When a POST arrives with Origin "https://x.other-net.ts.net"
    Then it is refused with 403

  Scenario: Another local app on another port is not this console
    Given Puente listens on its own port
    When a WebSocket and a POST arrive with Origin "http://localhost:3000"
    Then both are refused with 403

  Scenario: A page on this machine's own tailnet name is this console
    Given Tailscale says this machine is "mine.tail1234.ts.net"
    When a WebSocket and a POST arrive addressed to that name, with that name as Origin
    Then both are accepted

  Scenario: A command without an Origin is refused
    When a POST arrives with no Origin header
    Then it is refused with 403

  Scenario: Another machine of the same owner can still be shown in a frame
    Given Tailscale says this machine is "mine.tail1234.ts.net"
    When the page is asked for
    Then it may be framed by pages of "tail1234.ts.net" and by no other tailnet

  Scenario: The development server's origin is allowed only when Puente was started by it
    When a WebSocket arrives with Origin "http://localhost:5173"
    Then it is refused unless PUENTE_DEV_ORIGIN names that exact origin

Feature: Puente does not listen where others can reach it without a token
  Scenario: Listening outside loopback without a token does not start
    Given PUENTE_HOST is "0.0.0.0" and PUENTE_TOKEN is empty
    When Puente starts
    Then it ends at once and says why

  Scenario: Listening outside loopback with a token starts
    Given PUENTE_HOST is "0.0.0.0" and PUENTE_TOKEN is set
    When Puente starts
    Then it listens

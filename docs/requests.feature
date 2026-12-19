# Scenarios for requests that are not well formed: they get an error, and Puente keeps running.
# Each scenario has a test with the same name in test/requests.test.mjs.

Feature: A malformed request cannot stop the server
  Scenario: A path that is not valid percent-encoding gets 400
    When "GET /%" arrives
    Then the answer is 400 and /api/health still answers 200

  Scenario: A request line that is not a URL gets 400
    When "GET //" arrives
    Then the answer is 400 and /api/health still answers 200

  Scenario: A body that is not JSON gets 400
    When a POST arrives whose body is "{broken"
    Then the answer is 400 and /api/health still answers 200

  Scenario: Malformed requests get an error with a token set, before and after giving it
    Given PUENTE_TOKEN is set
    When "GET /%" and "GET //" arrive, without the token and with it
    Then each gets an error and /api/health still answers 200

  Scenario: A malformed path on a socket request is refused
    When a WebSocket is asked for at "//" or at "/%"
    Then it is refused and /api/health still answers 200

  Scenario: A path cannot reach a folder that merely starts like the interface's
    Given a folder next to the interface's whose name starts the same
    When a file in it is asked for through ".."
    Then the interface's own page is what comes back

Feature: Secrets do not ride on a GET
  Scenario: The saved screen password is not in the answer to a GET
    Given a password for the screen was saved
    When the screen's state is read with a GET
    Then the answer says one is saved and does not carry it
    And it is handed over only to a POST from Puente's own page

  Scenario: The access token does not stay in the address
    Given PUENTE_TOKEN is set
    When the page is opened with the token in the address
    Then the answer sets the cookie and sends the browser to the page without it, not to be cached or passed on

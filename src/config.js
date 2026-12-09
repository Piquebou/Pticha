// Pticha configuration (editable before building)
export const CONFIG = {
  // Server suggested on the sign-in screen (e.g. "matrix.example.com"), empty = none
  defaultServer: "",
  // Native OIDC: "client site" address shown by the authorization server during dynamic
  // registration (e.g. "https://www.example.com/"). Empty = the Matrix server's domain.
  oauthClientUri: "",
  // Native OIDC without dynamic registration: fixed client ID per issuer,
  // e.g. { "https://auth.example.com/": "01J..." }
  oauthStaticClients: {},
  // Company GIF libraries: Matrix rooms holding a GIF pack (MSC2545 format),
  // joined automatically and offered to everyone in the GIF picker. E.g. ["#gifs:example.com"]
  gifPackRooms: [],
};

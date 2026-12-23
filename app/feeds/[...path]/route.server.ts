// /feeds/*: the install's own feed service, behind the wall's address. The service itself publishes no port, so there is
// one address for people, badges, MCP apps and stop links. What is passed on, and what is not: ./forward.ts.
import { forward } from "./forward.ts";

const pass = (request: Request) => forward(request);
export { pass as DELETE, pass as GET, pass as HEAD, pass as OPTIONS, pass as PATCH, pass as POST };

// The embeddable wall: the same page as the wall, which sees this address and shows only the view link in its
// `#w=` part, read-only and in wall mode. public/_headers lets other sites frame this address and no other.
import Wall from "../page";

export default function Embed() {
  return <Wall />;
}

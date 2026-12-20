# Secret Objectives

Every game deals a random objective to White and a different hidden objective to Black.
Complete yours first to win (checkmate also wins).

Possible objectives: capture every enemy pawn, lose every pawn, promote a pawn,
capture the queen, give check 3 times, capture with a knight, march your king to the
far back rank, or capture a rook or better.

## Secret queen
One pawn per side is secretly a queen: it moves and captures like a queen but is
displayed as a pawn. Select your pawns to discover which one — its queen moves show
up as legal-move dots. The hint in the status line names your secret pawn's square,
but the bot's stays hidden (and yours is hidden from the bot's search).

## Notes
- No castling or en passant in this variant (custom move generation).
- SANs are standard where possible; secret-queen moves show as UCI (e.g. `e2e4`).
- The underlying standard FEN may lag behind after secret-queen moves; the variant
  board state is authoritative.

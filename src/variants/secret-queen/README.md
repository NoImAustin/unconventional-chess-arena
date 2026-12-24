# Secret Queen

Implemented from Endgame.ai's published Secret Queen rules.

- Normal chess starting position and ordinary chess rules.
- Before White's first move, each side secretly chooses one pawn. The player chooses on the board; the bot chooses internally.
- The chosen pawn uses queen movement; ordinary pawn moves, including a normal double push and en passant, do not reveal it.
- A queen-only move reveals the pawn as a queen.
- Giving check reveals the pawn as a queen.
- Reaching the last rank turns it into a visible queen without a promotion choice.
- If a move would leave the mover's king in check from the opponent's still-hidden queen, the move is rejected and that queen is revealed at its current square.
- Capturing a still-hidden secret queen removes it like a pawn. Its identity is not shown to the capturer until the game ends.
- When the game ends, both identities are exposed in the replay data and the frontend annotates the move list/replay so the hidden queens can be traced from the first move.

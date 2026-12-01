// The beat Commit beats plays, shared by ad.html (the grid you see) and sound.py (the drums you
// hear), so every lit cell is a hit. Steps are sixteenths; a bar is 16 of them. What the line
// below assigns is JSON, which sound.py reads.
window.PATTERN = {"bpm": 124, "drop": 60, "bars": [{"kick": [0, 4, 8, 12], "clap": [4, 12], "hat": [2, 6, 10, 14], "stab": [0, 3, 6, 10, 13]}, {"kick": [0, 4, 8, 12], "clap": [4, 12], "hat": [2, 6, 10, 11, 14], "stab": [0, 3, 6, 8, 11, 14]}, {"kick": [0, 4, 8, 12], "clap": [4, 12], "hat": [2, 6, 10, 14], "stab": [0, 3, 6, 10, 13]}, {"kick": [0, 4, 8, 10, 12], "clap": [4, 12, 13, 14, 15], "hat": [2, 6, 10, 14], "stab": [0, 3, 6, 10]}], "chords": [[53, 56, 60, 65], [49, 53, 56, 61], [51, 56, 60, 63], [51, 55, 58, 63]], "roots": [41, 37, 44, 39]};

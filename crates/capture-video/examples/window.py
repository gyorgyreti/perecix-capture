"""A made-up window for `record.rs`: four colours, a counter and a moving square. `window.py <seconds>`"""
import sys
import time
import tkinter

W, H = 640, 420
root = tkinter.Tk()
root.title("Perecix sample clock")
root.geometry(f"{W}x{H}+120+120")
root.attributes("-topmost", True)
c = tkinter.Canvas(root, width=W, height=H, highlightthickness=0)
c.pack()
for i, color in enumerate(["#c81e28", "#1ea03c", "#1e3cc8", "#f0f0f0"]):
    x, y = i % 2 * W // 2, i // 2 * H // 2
    c.create_rectangle(x, y, x + W // 2, y + H // 2, fill=color, outline="")
text = c.create_text(W // 2, H // 2, text="0", font=("Helvetica", 40))
square = c.create_rectangle(0, 0, 30, 30, fill="black")
start = time.time()


def tick():
    t = time.time() - start
    c.itemconfig(text, text=f"{t:.2f}")
    x = t * 200 % (W - 30)
    c.coords(square, x, H - 34, x + 30, H - 4)
    root.after(16, tick)


tick()
root.after(int(float(sys.argv[1]) * 1000), root.destroy)
root.mainloop()

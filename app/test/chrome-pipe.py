"""Pass Windows pipe handles to the isolated test browser without opening a port."""
import msvcrt
import os
import subprocess
import sys
import threading


def pump(src, dst):
    try:
        while chunk := os.read(src, 65536):
            while chunk:
                chunk = chunk[os.write(dst, chunk):]
    except OSError:
        pass
    finally:
        os.close(dst)


if __name__ == "__main__":
    for fd in (0, 1):
        msvcrt.setmode(fd, os.O_BINARY)
    reader, commands = os.pipe()
    events, writer = os.pipe()
    handles = [msvcrt.get_osfhandle(fd) for fd in (reader, writer)]
    for handle in handles:
        os.set_handle_inheritable(handle, True)
    startup = subprocess.STARTUPINFO(lpAttributeList={"handle_list": handles})
    option = f"--remote-debugging-io-pipes={handles[0]},{handles[1]}"
    with subprocess.Popen([sys.argv[1], option, *sys.argv[2:]], startupinfo=startup,
                          stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as browser:
        os.close(reader)
        os.close(writer)
        threading.Thread(target=pump, args=(events, 1), daemon=True).start()
        try:
            pump(0, commands)
        finally:
            try:
                browser.wait(timeout=2)
            except subprocess.TimeoutExpired:
                browser.terminate()

"""cap.py: runs a command, and everything it starts, on part of the CPU.

  python tools/voice-fit/cap.py [--share 0.5] -- <command> [args]

Puts itself in a Windows job object that allows only the last share of the CPU's threads, at
below-normal priority, then runs the command. The limit belongs to the job, so no child can
raise it: at 0.5 on a 12-thread PC the whole tree has 6 threads and can't pass 50%. Killing this
process kills the tree. The numbers of threads PyTorch, NumPy and MFA's maths start are set to match.

At the end it prints the exit code, the share of the whole CPU used, and the most memory the
tree had committed. Exits 0 if the command did, else 1. It doesn't limit the graphics card.
"""
import ctypes, os, subprocess, sys, time
from ctypes import wintypes as W

BELOW_NORMAL = 0x4000
LIMIT_AFFINITY, LIMIT_PRIORITY, LIMIT_KILL_ON_CLOSE = 0x10, 0x20, 0x2000
BASIC_ACCOUNTING, EXTENDED_LIMIT = 1, 9


class Basic(ctypes.Structure):
    _fields_ = [('PerProcessUserTime', ctypes.c_int64), ('PerJobUserTime', ctypes.c_int64), ('LimitFlags', W.DWORD),
                ('MinWorkingSet', ctypes.c_size_t), ('MaxWorkingSet', ctypes.c_size_t), ('ActiveProcessLimit', W.DWORD),
                ('Affinity', ctypes.c_size_t), ('PriorityClass', W.DWORD), ('SchedulingClass', W.DWORD)]


class Extended(ctypes.Structure):
    _fields_ = [('Basic', Basic), ('Io', ctypes.c_uint64 * 6), ('ProcessMemoryLimit', ctypes.c_size_t), ('JobMemoryLimit', ctypes.c_size_t),
                ('PeakProcessMemory', ctypes.c_size_t), ('PeakJobMemory', ctypes.c_size_t)]


class Accounting(ctypes.Structure):
    _fields_ = [('User', ctypes.c_int64), ('Kernel', ctypes.c_int64), ('PeriodUser', ctypes.c_int64), ('PeriodKernel', ctypes.c_int64),
                ('PageFaults', W.DWORD), ('Total', W.DWORD), ('Active', W.DWORD), ('Terminated', W.DWORD)]


def main():
    a = sys.argv[1:]
    if '--' not in a:
        raise SystemExit(__doc__)
    cmd, a = a[a.index('--') + 1:], a[:a.index('--')]
    share = float(a[a.index('--share') + 1]) if '--share' in a else 0.5
    n = os.cpu_count()
    use = max(1, int(n * share))
    k = ctypes.WinDLL('kernel32', use_last_error=True)
    k.CreateJobObjectW.restype = k.GetCurrentProcess.restype = W.HANDLE
    k.CreateJobObjectW.argtypes = [ctypes.c_void_p, W.LPCWSTR]
    k.SetInformationJobObject.argtypes = [W.HANDLE, ctypes.c_int, ctypes.c_void_p, W.DWORD]
    k.QueryInformationJobObject.argtypes = [W.HANDLE, ctypes.c_int, ctypes.c_void_p, W.DWORD, ctypes.c_void_p]
    k.AssignProcessToJobObject.argtypes = [W.HANDLE, W.HANDLE]
    job = k.CreateJobObjectW(None, None)
    e = Extended()
    e.Basic.LimitFlags = LIMIT_AFFINITY | LIMIT_PRIORITY | LIMIT_KILL_ON_CLOSE
    e.Basic.Affinity = ((1 << use) - 1) << (n - use)          # the last threads; Windows leans on the first
    e.Basic.PriorityClass = BELOW_NORMAL
    if not job or not k.SetInformationJobObject(job, EXTENDED_LIMIT, ctypes.byref(e), ctypes.sizeof(e)) \
            or not k.AssignProcessToJobObject(job, k.GetCurrentProcess()):
        raise SystemExit(f'cap.py: Windows refused the limit (error {ctypes.get_last_error()}); nothing was run')
    for v in ('OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS'):
        os.environ.setdefault(v, str(max(1, use // 2)))
    print(f'cap: {use} of {n} threads', flush=True)
    t0 = time.time()
    try:
        code = subprocess.call(cmd)
    except KeyboardInterrupt:
        code = 130
    t = time.time() - t0
    c = Accounting()
    k.QueryInformationJobObject(job, BASIC_ACCOUNTING, ctypes.byref(c), ctypes.sizeof(c), None)
    k.QueryInformationJobObject(job, EXTENDED_LIMIT, ctypes.byref(e), ctypes.sizeof(e), None)
    print(f'cap: exit {code if code < 1 << 31 else hex(code)}, {t:.0f} s, {(c.User + c.Kernel) / 1e7 / t / n * 100:.0f}% of the CPU on average, '
          f'{e.PeakJobMemory / 1e9:.1f} GB committed at most', flush=True)
    sys.stdout.flush()
    os._exit(1 if code else 0)


if __name__ == '__main__':
    main()

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LcuDiscoveryWatcher,
  buildUnifiedPowerShellScript,
  discoverLcuCredentials,
  discoverLcuDiagnostics,
  parseLeagueUxCommandLine,
  parseLockfileContent,
  parsePowerShellCimOutput,
  parsePowerShellDiscoveryOutput,
  parseRiotClientInstallsJson,
  parseRiotProductSettingsYaml,
  parseWmicCsvOutput,
  type CommandRunner,
  type FsAdapter,
} from "../src/discovery.js";

function createMemoryFs(files: Record<string, string>): FsAdapter {
  const normalized = new Map<string, string>();
  for (const [k, v] of Object.entries(files)) {
    normalized.set(k.toLowerCase(), v);
  }
  return {
    existsSync: (p: string) => normalized.has(p.toLowerCase()),
    readFileSync: (p: string) => {
      const found = normalized.get(p.toLowerCase());
      if (found === undefined) {
        throw new Error(`ENOENT: ${p}`);
      }
      return found;
    },
  };
}

describe("LCU discovery (Windows PowerShell CIM, UAC elevation, WMIC, Riot metadata & lockfile)", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("parsePowerShellCimOutput & parseLeagueUxCommandLine", () => {
    it("parses single JSON object with UTF-8 BOM and extracts --app-port & --remoting-auth-token", () => {
      const singleJson =
        '\uFEFF{"ProcessId":14820,"ExecutablePath":"C:\\\\Riot Games\\\\League of Legends\\\\LeagueClientUx.exe","CommandLine":"\\"C:\\\\Riot Games\\\\League of Legends\\\\LeagueClientUx.exe\\" \\"--riotclient-auth-token=rcTok\\" \\"--remoting-auth-token=AbC_123-xyz==\\" \\"--app-port=54321\\" \\"--install-directory=C:\\\\Riot Games\\\\League of Legends\\""}';

      const entries = parsePowerShellCimOutput(singleJson);
      expect(entries).toHaveLength(1);
      expect(entries[0]).toEqual({
        processId: 14820,
        executablePath: "C:\\Riot Games\\League of Legends\\LeagueClientUx.exe",
        commandLine: expect.stringContaining("--app-port=54321"),
      });

      const creds = parseLeagueUxCommandLine(
        entries[0].commandLine!,
        entries[0].processId,
        "powershell"
      );
      expect(creds).toEqual({
        pid: 14820,
        port: 54321,
        password: "AbC_123-xyz==",
        protocol: "https",
        source: "powershell",
        installDir: "C:\\Riot Games\\League of Legends",
      });
    });

    it("parses JSON array output from PowerShell CIM (multiple LeagueClientUx processes)", () => {
      const arrayJson = JSON.stringify([
        {
          ProcessId: 1001,
          ExecutablePath: "C:\\Riot Games\\League of Legends\\LeagueClientUx.exe",
          CommandLine: "LeagueClientUx.exe --type=renderer --no-sandbox",
        },
        {
          ProcessId: 1002,
          ExecutablePath: "C:\\Riot Games\\League of Legends\\LeagueClientUx.exe",
          CommandLine:
            'LeagueClientUx.exe --remoting-auth-token="Token_999" --app-port="61234" --install-directory="D:\\Games\\LoL"',
        },
      ]);

      const entries = parsePowerShellCimOutput(arrayJson);
      expect(entries).toHaveLength(2);
      expect(entries[1].processId).toBe(1002);

      const creds = parseLeagueUxCommandLine(
        entries[1].commandLine!,
        entries[1].processId,
        "powershell"
      );
      expect(creds).toEqual({
        pid: 1002,
        port: 61234,
        password: "Token_999",
        protocol: "https",
        source: "powershell",
        installDir: "D:\\Games\\LoL",
      });
    });
  });

  describe("Windows UAC-elevated LeagueClientUx.exe fallback", () => {
    it("falls back seamlessly to ExecutablePath adjacent lockfile when CommandLine is empty due to UAC elevation", async () => {
      const psOutput = JSON.stringify({
        ProcessId: 22014,
        ExecutablePath: "H:\\CustomRiot\\League of Legends\\LeagueClientUx.exe",
        CommandLine: "",
      });

      const commandRunner: CommandRunner = vi.fn(async (cmd) => {
        if (cmd === "powershell.exe") {
          return { stdout: psOutput, stderr: "", exitCode: 0 };
        }
        return { stdout: "", stderr: "should not be needed", exitCode: 1 };
      });

      const fsAdapter = createMemoryFs({
        "H:\\CustomRiot\\League of Legends\\lockfile":
          "LeagueClient:22014:58910:UacFallbackSecret_77:https",
      });

      const creds = await discoverLcuCredentials({
        platform: "win32",
        commandRunner,
        fsAdapter,
      });

      expect(creds).toEqual({
        pid: 22014,
        port: 58910,
        password: "UacFallbackSecret_77",
        protocol: "https",
        source: "lockfile",
        installDir: "H:\\CustomRiot\\League of Legends",
      });
      // PowerShell alone resolved via ExecutablePath -> lockfile without needing WMIC
      expect(commandRunner).toHaveBeenCalledTimes(1);
    });

    it("resolves credentials via PowerShell shared-read LockfileContent even when direct fs read fails due to file lock", async () => {
      const psOutput = JSON.stringify({
        ProcessId: 33019,
        ExecutablePath: "H:\\LockedVault\\League of Legends\\LeagueClientUx.exe",
        CommandLine: "",
        LockfileContent:
          "LeagueClient:33019:59123:SharedReadPowerShellTok_88:https",
      });

      const commandRunner: CommandRunner = vi.fn(async (cmd) => {
        if (cmd === "powershell.exe") {
          return { stdout: psOutput, stderr: "", exitCode: 0 };
        }
        return { stdout: "", stderr: "", exitCode: 1 };
      });

      const lockedFs: FsAdapter = {
        existsSync: () => false,
        readFileSync: () => {
          throw new Error("EBUSY: resource busy or locked");
        },
      };

      const creds = await discoverLcuCredentials({
        platform: "win32",
        commandRunner,
        fsAdapter: lockedFs,
      });

      expect(creds).toEqual({
        pid: 33019,
        port: 59123,
        password: "SharedReadPowerShellTok_88",
        protocol: "https",
        source: "lockfile",
        installDir: "H:\\LockedVault\\League of Legends",
      });
      expect(commandRunner).toHaveBeenCalledTimes(1);
    });
  });

  describe("Windows WMIC fallback (/VALUE and /FORMAT:CSV with CRLF)", () => {
    it("parses WMIC /VALUE output with CRLF line endings", () => {
      const wmicValue = [
        "\r\n",
        "CommandLine=\"C:\\Riot Games\\League of Legends\\LeagueClientUx.exe\" \"--remoting-auth-token=WmicValTok_1\" \"--app-port=51111\"\r\n",
        "ExecutablePath=C:\\Riot Games\\League of Legends\\LeagueClientUx.exe\r\n",
        "ProcessId=4410\r\n",
        "\r\n",
      ].join("");

      const entries = parseWmicCsvOutput(wmicValue);
      expect(entries).toHaveLength(1);
      expect(entries[0]).toEqual({
        processId: 4410,
        executablePath: "C:\\Riot Games\\League of Legends\\LeagueClientUx.exe",
        commandLine: expect.stringContaining("--remoting-auth-token=WmicValTok_1"),
      });
    });

    it("parses WMIC /FORMAT:CSV output with CRLF and commas inside CommandLine", () => {
      const wmicCsv = [
        "Node,CommandLine,ExecutablePath,ProcessId\r\n",
        'GAMING-PC,"C:\\Games\\League of Legends\\LeagueClientUx.exe" --flags=a,b,c --remoting-auth-token=CsvTok_42 --app-port=52222,C:\\Games\\League of Legends\\LeagueClientUx.exe,8821\r\n',
      ].join("");

      const entries = parseWmicCsvOutput(wmicCsv);
      expect(entries).toHaveLength(1);
      expect(entries[0]).toEqual({
        processId: 8821,
        executablePath: "C:\\Games\\League of Legends\\LeagueClientUx.exe",
        commandLine: expect.stringContaining("--flags=a,b,c"),
      });

      const creds = parseLeagueUxCommandLine(
        entries[0].commandLine!,
        entries[0].processId,
        "wmic"
      );
      expect(creds).toMatchObject({
        pid: 8821,
        port: 52222,
        password: "CsvTok_42",
        source: "wmic",
      });
    });

    it("falls back to WMIC when PowerShell fails on Windows", async () => {
      const commandRunner: CommandRunner = vi.fn(async (cmd) => {
        if (cmd === "powershell.exe") {
          return { stdout: "", stderr: "PowerShell restricted", exitCode: 1 };
        }
        if (cmd === "wmic") {
          return {
            stdout:
              "CommandLine=LeagueClientUx.exe --remoting-auth-token=FallbackWmic99 --app-port=53333\r\nExecutablePath=C:\\Riot Games\\League of Legends\\LeagueClientUx.exe\r\nProcessId=9123\r\n",
            stderr: "",
            exitCode: 0,
          };
        }
        return { stdout: "", stderr: "", exitCode: 1 };
      });

      const creds = await discoverLcuCredentials({
        platform: "win32",
        commandRunner,
        fsAdapter: createMemoryFs({}),
      });

      expect(creds).toEqual({
        pid: 9123,
        port: 53333,
        password: "FallbackWmic99",
        protocol: "https",
        source: "wmic",
        installDir: "C:\\Riot Games\\League of Legends",
      });
    });
  });

  describe("Riot product_settings.yaml, customInstallDir, drive fallbacks & 0-byte resilience", () => {
    const failingRunner: CommandRunner = async () => ({
      stdout: "",
      stderr: "unavailable",
      exitCode: 1,
    });

    it("resolves custom install directory from Riot Client league_of_legends.live.product_settings.yaml", async () => {
      const yamlContent = [
        "product_install_full_path: \"F:/RiotCustom/League of Legends\"",
        "product_install_root: \"F:/RiotCustom\"",
      ].join("\n");

      expect(parseRiotProductSettingsYaml(yamlContent)).toBe(
        "F:\\RiotCustom\\League of Legends"
      );

      const fsAdapter = createMemoryFs({
        "C:\\ProgramData\\Riot Games\\Metadata\\league_of_legends.live\\league_of_legends.live.product_settings.yaml":
          yamlContent,
        "F:\\RiotCustom\\League of Legends\\lockfile":
          "LeagueClient:7777:55512:YamlResolvedToken:https",
      });

      const spyRunner = vi.fn(failingRunner);
      const creds = await discoverLcuCredentials({
        platform: "win32",
        commandRunner: spyRunner,
        fsAdapter,
        env: { PROGRAMDATA: "C:\\ProgramData" },
      });

      expect(creds).toEqual({
        pid: 7777,
        port: 55512,
        password: "YamlResolvedToken",
        protocol: "https",
        source: "lockfile",
        installDir: "F:\\RiotCustom\\League of Legends",
      });
      // Fast lockfile scan succeeds in <1ms without spawning PowerShell
      expect(spyRunner).not.toHaveBeenCalled();
    });

    it("resolves candidate League install dirs from RiotClientInstalls.json before spawning PowerShell", async () => {
      const installsJson = JSON.stringify({
        associated_client: {
          "E:/CustomRiotInstall/League of Legends/":
            "C:/Riot Games/Riot Client/RiotClientServices.exe",
        },
        rc_default: "D:/RiotGamesRoot/Riot Client/RiotClientServices.exe",
      });

      const parsedDirs = parseRiotClientInstallsJson(installsJson);
      expect(parsedDirs).toContain("E:\\CustomRiotInstall\\League of Legends");
      expect(parsedDirs).toContain("D:\\RiotGamesRoot\\League of Legends");
      expect(parsedDirs).toContain("C:\\Riot Games\\League of Legends");

      const fsAdapter = createMemoryFs({
        "C:\\ProgramData\\Riot Games\\RiotClientInstalls.json": installsJson,
        "E:\\CustomRiotInstall\\League of Legends\\lockfile":
          "LeagueClient:6123:57777:InstallsJsonTok:https",
      });

      const spyRunner = vi.fn(failingRunner);
      const creds = await discoverLcuCredentials({
        platform: "win32",
        commandRunner: spyRunner,
        fsAdapter,
        env: { PROGRAMDATA: "C:\\ProgramData" },
      });

      expect(creds).toEqual({
        pid: 6123,
        port: 57777,
        password: "InstallsJsonTok",
        protocol: "https",
        source: "lockfile",
        installDir: "E:\\CustomRiotInstall\\League of Legends",
      });
      expect(spyRunner).not.toHaveBeenCalled();
    });

    it("checks expanded Windows drive fallbacks (C-G) in <1ms before spawning PowerShell", async () => {
      const fsAdapter = createMemoryFs({
        "F:\\Games\\League of Legends\\lockfile":
          "LeagueClient:4512:56611:FastDriveFallbackTok:https",
      });

      const spyRunner = vi.fn(failingRunner);
      const creds = await discoverLcuCredentials({
        platform: "win32",
        commandRunner: spyRunner,
        fsAdapter,
        env: { PROGRAMDATA: "C:\\ProgramData" },
      });

      expect(creds).toEqual({
        pid: 4512,
        port: 56611,
        password: "FastDriveFallbackTok",
        protocol: "https",
        source: "lockfile",
        installDir: "F:\\Games\\League of Legends",
      });
      expect(spyRunner).not.toHaveBeenCalled();
    });

    it("falls back to C:\\Riot Games\\League of Legends\\lockfile when metadata is absent", async () => {
      const fsAdapter = createMemoryFs({
        "C:\\Riot Games\\League of Legends\\lockfile":
          "\uFEFFLeagueClient:3311:50444:DefaultDriveTok:https\r\n",
      });

      const creds = await discoverLcuCredentials({
        platform: "win32",
        commandRunner: failingRunner,
        fsAdapter,
        env: { PROGRAMDATA: "C:\\ProgramData" },
      });

      expect(creds).toEqual({
        pid: 3311,
        port: 50444,
        password: "DefaultDriveTok",
        protocol: "https",
        source: "lockfile",
        installDir: "C:\\Riot Games\\League of Legends",
      });
    });

    it("prioritizes user-selected customInstallDir over Riot metadata and default drives", async () => {
      const fsAdapter = createMemoryFs({
        "G:\\MyLeague\\lockfile": "LeagueClient:8888:56001:CustomDirToken:https",
        "C:\\Riot Games\\League of Legends\\lockfile":
          "LeagueClient:9999:56002:DefaultDriveToken:https",
      });

      const creds = await discoverLcuCredentials({
        platform: "win32",
        customInstallDir: "G:\\MyLeague",
        commandRunner: failingRunner,
        fsAdapter,
      });

      expect(creds).toEqual({
        pid: 8888,
        port: 56001,
        password: "CustomDirToken",
        protocol: "https",
        source: "lockfile",
        installDir: "G:\\MyLeague",
      });
    });

    it("handles 0-byte transient and partially written lockfiles without throwing", async () => {
      expect(parseLockfileContent("")).toBeNull();
      expect(parseLockfileContent("   \r\n")).toBeNull();
      expect(parseLockfileContent("LeagueClient:1234")).toBeNull();
      expect(parseLockfileContent("LeagueClient:abc:50000:pw:https")).toBeNull();
      expect(parseLockfileContent("LeagueClient:1234:99999:pw:https")).toBeNull();

      // 0-byte lockfile in customInstallDir gracefully skips to next valid fallback
      const fsAdapter = createMemoryFs({
        "G:\\MyLeague\\lockfile": "",
        "C:\\Riot Games\\League of Legends\\lockfile":
          "LeagueClient:4040:51234:ValidAfterEmpty:https",
      });

      const creds = await discoverLcuCredentials({
        platform: "win32",
        customInstallDir: "G:\\MyLeague",
        commandRunner: failingRunner,
        fsAdapter,
      });

      expect(creds).toMatchObject({
        pid: 4040,
        port: 51234,
        password: "ValidAfterEmpty",
      });
    });
  });

  describe("LcuDiscoveryWatcher with real temp directory", () => {
    it("emits 'found' when lockfile appears, emits again on port/token change, and emits 'lost' when removed", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "riftlink-watcher-"));
      tempDirs.push(tmpDir);
      const lockfilePath = path.join(tmpDir, "lockfile");

      const noopRunner: CommandRunner = async () => ({
        stdout: "",
        stderr: "",
        exitCode: 1,
      });

      const watcher = new LcuDiscoveryWatcher({
        platform: "linux",
        customLockfilePath: lockfilePath,
        pollIntervalMs: 30,
        commandRunner: noopRunner,
      });

      const foundEvents: Array<{ port: number; password: string }> = [];
      let lostCount = 0;

      watcher.on("found", (creds) => {
        foundEvents.push({ port: creds.port, password: creds.password });
      });
      watcher.on("lost", () => {
        lostCount += 1;
      });

      watcher.start();
      try {
        // Initially nothing exists
        await new Promise((r) => setTimeout(r, 70));
        expect(foundEvents).toHaveLength(0);
        expect(watcher.getCurrent()).toBeNull();

        // Simulate transient 0-byte file first -> must NOT emit found
        fs.writeFileSync(lockfilePath, "", "utf8");
        await new Promise((r) => setTimeout(r, 70));
        expect(foundEvents).toHaveLength(0);

        // Write valid lockfile -> emits "found"
        fs.writeFileSync(lockfilePath, "LeagueClient:5000:54001:FirstTok:https", "utf8");
        await vi.waitFor(() => {
          expect(foundEvents).toHaveLength(1);
        });
        expect(foundEvents[0]).toEqual({ port: 54001, password: "FirstTok" });
        expect(watcher.getCurrent()?.port).toBe(54001);

        // Rotate lockfile port/token -> emits "found" again
        fs.writeFileSync(lockfilePath, "LeagueClient:5001:54002:SecondTok:https", "utf8");
        await vi.waitFor(() => {
          expect(foundEvents).toHaveLength(2);
        });
        expect(foundEvents[1]).toEqual({ port: 54002, password: "SecondTok" });

        // Remove lockfile -> emits "lost"
        fs.unlinkSync(lockfilePath);
        await vi.waitFor(() => {
          expect(lostCount).toBe(1);
        });
        expect(watcher.getCurrent()).toBeNull();
      } finally {
        watcher.stop();
      }
    });

    it("guards pollOnce() with an in-flight boolean so slow PowerShell polls never pile up concurrently", async () => {
      let activeCalls = 0;
      let maxConcurrentCalls = 0;
      let totalCalls = 0;

      const slowRunner: CommandRunner = async () => {
        totalCalls += 1;
        activeCalls += 1;
        maxConcurrentCalls = Math.max(maxConcurrentCalls, activeCalls);
        await new Promise((r) => setTimeout(r, 60));
        activeCalls -= 1;
        return { stdout: "", stderr: "", exitCode: 1 };
      };

      const watcher = new LcuDiscoveryWatcher({
        platform: "win32",
        commandRunner: slowRunner,
        fsAdapter: createMemoryFs({}),
      });

      await Promise.all([
        watcher.pollOnce(),
        watcher.pollOnce(),
        watcher.pollOnce(),
      ]);

      expect(maxConcurrentCalls).toBe(1);
      // 1 PowerShell + 1 WMIC from the single non-overlapping poll
      expect(totalCalls).toBe(2);
    });
  });

  describe("Unified Windows discovery edge cases (Vanguard EBUSY, stale lockfiles, Registry, Admin ACL, PATH fallback)", () => {
    it("reads EBUSY-locked C:\\Riot Games\\League of Legends\\lockfile via unified PowerShell shared-read even when Vanguard hides CommandLine and ExecutablePath", async () => {
      const ebusyFs: FsAdapter = {
        existsSync: (p: string) =>
          p.toLowerCase() === "c:\\riot games\\league of legends\\lockfile",
        readFileSync: () => {
          const err = new Error("EBUSY: resource busy or locked") as NodeJS.ErrnoException;
          err.code = "EBUSY";
          throw err;
        },
      };

      const commandRunner: CommandRunner = vi.fn(async (cmd, args) => {
        if (cmd === "powershell.exe") {
          // Verify unified script includes UTF-8 encoding, Registry scan, and C: default lockfile seed
          const script = args[args.length - 1] ?? "";
          expect(script).toContain("OutputEncoding");
          expect(script).toContain("C:\\Riot Games\\League of Legends\\lockfile");
          expect(script).toContain("Riot Game league_of_legends*");

          return {
            stdout: JSON.stringify({
              Processes: [
                {
                  ProcessId: 18442,
                  Name: "LeagueClientUx.exe",
                  ExecutablePath: null,
                  CommandLine: null,
                  LockfileContent: null,
                },
              ],
              Lockfiles: [
                {
                  Path: "C:\\Riot Games\\League of Legends\\lockfile",
                  Content: "LeagueClient:18442:59876:VanguardSharedTok_99:https",
                },
              ],
              LeagueRunning: true,
              AccessDenied: false,
            }),
            stderr: "",
            exitCode: 0,
          };
        }
        return { stdout: "", stderr: "", exitCode: 1 };
      });

      const diag = await discoverLcuDiagnostics({
        platform: "win32",
        fsAdapter: ebusyFs,
        commandRunner,
      });

      expect(diag.credentials).toEqual({
        pid: 18442,
        port: 59876,
        password: "VanguardSharedTok_99",
        protocol: "https",
        source: "lockfile",
        installDir: "C:\\Riot Games\\League of Legends",
      });
      expect(diag.leagueProcessRunning).toBe(true);
      expect(diag.accessDenied).toBe(false);
      expect(diag.hint).toBeNull();
      expect(commandRunner).toHaveBeenCalledTimes(1);
    });

    it("skips stale dead-port lockfile on C: and connects to active League client on D: via verifyPort", async () => {
      const fsAdapter = createMemoryFs({
        "C:\\Riot Games\\League of Legends\\lockfile":
          "LeagueClient:1111:51111:StaleDeadToken:https",
        "D:\\Games\\League of Legends\\lockfile":
          "LeagueClient:2222:62222:LiveActiveToken:https",
      });

      const verifyPort = vi.fn(async (port: number) => port === 62222);

      const creds = await discoverLcuCredentials({
        platform: "win32",
        fsAdapter,
        verifyPort,
        commandRunner: async () => ({ stdout: "", stderr: "", exitCode: 1 }),
      });

      expect(creds).toEqual({
        pid: 2222,
        port: 62222,
        password: "LiveActiveToken",
        protocol: "https",
        source: "lockfile",
        installDir: "D:\\Games\\League of Legends",
      });
      expect(verifyPort).toHaveBeenCalledWith(51111);
      expect(verifyPort).toHaveBeenCalledWith(62222);
    });

    it("surfaces actionable Administrator hint when League is running and lockfile access is denied", async () => {
      const commandRunner: CommandRunner = vi.fn(async (cmd) => {
        if (cmd === "powershell.exe") {
          return {
            stdout: JSON.stringify({
              Processes: [{ ProcessId: 7711, Name: "LeagueClientUx.exe" }],
              Lockfiles: [],
              LeagueRunning: true,
              AccessDenied: true,
            }),
            stderr: "",
            exitCode: 0,
          };
        }
        return { stdout: "", stderr: "", exitCode: 1 };
      });

      const diag = await discoverLcuDiagnostics({
        platform: "win32",
        fsAdapter: createMemoryFs({}),
        commandRunner,
      });

      expect(diag.credentials).toBeNull();
      expect(diag.leagueProcessRunning).toBe(true);
      expect(diag.accessDenied).toBe(true);
      expect(diag.hint).toContain("Administrator");
    });

    it("falls back to full System32 WindowsPowerShell path when bare powershell.exe fails with ENOENT", async () => {
      const calledCommands: string[] = [];
      const commandRunner: CommandRunner = vi.fn(async (cmd) => {
        calledCommands.push(cmd);
        if (cmd === "powershell.exe") {
          return { stdout: "", stderr: "spawn powershell.exe ENOENT", exitCode: 1 };
        }
        if (cmd.toLowerCase().endsWith("\\system32\\windowspowershell\\v1.0\\powershell.exe")) {
          return {
            stdout: JSON.stringify({
              Processes: [],
              Lockfiles: [
                {
                  Path: "X:\\CustomSSD\\LoL\\lockfile",
                  Content: "LeagueClient:9090:57444:FullPathPsTok:https",
                },
              ],
              LeagueRunning: true,
              AccessDenied: false,
            }),
            stderr: "",
            exitCode: 0,
          };
        }
        return { stdout: "", stderr: "", exitCode: 1 };
      });

      const creds = await discoverLcuCredentials({
        platform: "win32",
        fsAdapter: createMemoryFs({}),
        commandRunner,
        env: { SystemRoot: "C:\\Windows" },
      });

      expect(creds).toEqual({
        pid: 9090,
        port: 57444,
        password: "FullPathPsTok",
        protocol: "https",
        source: "lockfile",
        installDir: "X:\\CustomSSD\\LoL",
      });
      expect(calledCommands).toEqual([
        "powershell.exe",
        "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
      ]);
    });

    it("parses unified PowerShell JSON and safely escapes single quotes in seed paths", () => {
      const script = buildUnifiedPowerShellScript(["D:\\O'Connor Games\\League of Legends\\lockfile"]);
      expect(script).toContain("D:\\O''Connor Games\\League of Legends\\lockfile");

      const parsed = parsePowerShellDiscoveryOutput(
        JSON.stringify({
          Processes: { ProcessId: 123, Name: "LeagueClientUx.exe" },
          Lockfiles: { Path: "C:\\Riot Games\\League of Legends\\lockfile", Content: "LeagueClient:123:55555:Tok:https" },
          LeagueRunning: true,
          AccessDenied: false,
        })
      );
      expect(parsed.processes).toHaveLength(1);
      expect(parsed.lockfiles).toHaveLength(1);
      expect(parsed.leagueProcessRunning).toBe(true);
    });

    it("does NOT spawn wmic when PowerShell succeeds cleanly with no League process running", async () => {
      const calledCommands: string[] = [];
      const commandRunner: CommandRunner = vi.fn(async (cmd) => {
        calledCommands.push(cmd);
        if (cmd === "powershell.exe") {
          return {
            stdout: JSON.stringify({
              Processes: [],
              Lockfiles: [],
              LeagueRunning: false,
              AccessDenied: false,
            }),
            stderr: "",
            exitCode: 0,
          };
        }
        return { stdout: "", stderr: "wmic should never be called", exitCode: 1 };
      });

      const diag = await discoverLcuDiagnostics({
        platform: "win32",
        fsAdapter: createMemoryFs({}),
        commandRunner,
      });

      expect(diag.credentials).toBeNull();
      expect(diag.leagueProcessRunning).toBe(false);
      expect(calledCommands).toEqual(["powershell.exe"]);
    });

    it("triggers instant fs.watch detection when lockfile is created while pollIntervalMs is 60s", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "riftlink-fswatch-"));
      tempDirs.push(tmpDir);
      const lockfilePath = path.join(tmpDir, "lockfile");

      const watcher = new LcuDiscoveryWatcher({
        platform: "linux",
        customLockfilePath: lockfilePath,
        pollIntervalMs: 60_000, // 1 minute — forces detection to rely on fs.watch trigger!
        commandRunner: async () => ({ stdout: "", stderr: "", exitCode: 1 }),
      });

      const foundEvents: Array<{ port: number; password: string }> = [];
      watcher.on("found", (creds) => {
        foundEvents.push({ port: creds.port, password: creds.password });
      });

      watcher.start();
      try {
        // Let initial poll finish with no lockfile present
        await new Promise((r) => setTimeout(r, 60));
        expect(foundEvents).toHaveLength(0);

        // Create lockfile AFTER watcher is already running -> fs.watch should detect in < 800ms
        fs.writeFileSync(
          lockfilePath,
          "LeagueClient:7777:58123:FsWatchTriggerTok:https",
          "utf8"
        );

        await vi.waitFor(
          () => {
            expect(foundEvents).toHaveLength(1);
          },
          { timeout: 2500 }
        );
        expect(foundEvents[0]).toEqual({
          port: 58123,
          password: "FsWatchTriggerTok",
        });
      } finally {
        watcher.stop();
      }
    });
  });
});

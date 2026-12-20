//go:build linux

package resources

import (
	"math"
	"os"
	"path/filepath"
	"testing"

	"github.com/Vibinchandar2299/Viva-Proctoring/internal/config"
)

func TestSampleLinuxRAM_MeminfoAndCgroupV2(t *testing.T) {
	dir := t.TempDir()
	meminfo := filepath.Join(dir, "meminfo")
	cgMax := filepath.Join(dir, "memory.max")
	cgCurr := filepath.Join(dir, "memory.current")

	// 8192 MB total, 4096 MB available
	if err := os.WriteFile(meminfo, []byte(
		"MemTotal:        8388608 kB\nMemAvailable:    4194304 kB\n",
	), 0o600); err != nil {
		t.Fatal(err)
	}

	// Missing cgroup files -> falls back cleanly to /proc/meminfo
	tot, avail, pct := sampleLinuxRAMFromPaths(meminfo, cgMax, cgCurr)
	if tot != 8192 || avail != 4096 || math.Abs(pct-50.0) > 0.1 {
		t.Fatalf("Expected 8192/4096/50%%, got %d/%d/%.2f%%", tot, avail, pct)
	}

	// cgroup v2 limit smaller than host RAM (1024 MB limit, 256 MB used -> 768 MB available, 25% used)
	if err := os.WriteFile(cgMax, []byte("1073741824\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(cgCurr, []byte("268435456\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	totCg, availCg, pctCg := sampleLinuxRAMFromPaths(meminfo, cgMax, cgCurr)
	if totCg != 1024 || availCg != 768 || math.Abs(pctCg-25.0) > 0.1 {
		t.Fatalf("Expected cgroup v2 1024/768/25%%, got %d/%d/%.2f%%", totCg, availCg, pctCg)
	}

	// cgroup v2 "max" -> keeps host /proc/meminfo values
	if err := os.WriteFile(cgMax, []byte("max\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	totMax, availMax, _ := sampleLinuxRAMFromPaths(meminfo, cgMax, cgCurr)
	if totMax != 8192 || availMax != 4096 {
		t.Fatalf("Expected host meminfo under cgroup max, got %d/%d", totMax, availMax)
	}
}

func TestSampleLinuxRAM_MissingAndMalformedFiles(t *testing.T) {
	dir := t.TempDir()
	tot, avail, pct := sampleLinuxRAMFromPaths(
		filepath.Join(dir, "missing_meminfo"),
		filepath.Join(dir, "missing_max"),
		filepath.Join(dir, "missing_curr"),
	)
	if tot != 8192 || avail != 4096 || math.Abs(pct-50.0) > 0.1 {
		t.Fatalf("Expected safe fallback 8192/4096/50%%, got %d/%d/%.2f%%", tot, avail, pct)
	}

	badMem := filepath.Join(dir, "bad_meminfo")
	_ = os.WriteFile(badMem, []byte("MemTotal: notanumber\nGarbageLine\n"), 0o600)
	totB, availB, _ := sampleLinuxRAMFromPaths(badMem, filepath.Join(dir, "missing_max"), filepath.Join(dir, "missing_curr"))
	if totB != 8192 || availB != 4096 {
		t.Fatalf("Expected safe fallback on malformed meminfo, got %d/%d", totB, availB)
	}
}

func TestSampleLinuxCPU_SuccessiveDeltasAndMissingFile(t *testing.T) {
	rm := NewResourceMonitor(config.DefaultConfig())
	defer rm.Stop()
	// Reset previous sample counters for deterministic calculation
	rm.prevLinuxTotal = 0
	rm.prevLinuxIdle = 0

	dir := t.TempDir()
	statPath := filepath.Join(dir, "stat")

	// Missing file -> safe fallback 20.0%
	if pct := rm.sampleLinuxCPUFromPath(statPath); pct != 20.0 {
		t.Fatalf("Expected 20.0 fallback on missing /proc/stat, got %f", pct)
	}

	// First sample initializes baseline -> returns 15.0%
	_ = os.WriteFile(statPath, []byte("cpu  100 0 100 800 0 0 0 0\n"), 0o600)
	if pct := rm.sampleLinuxCPUFromPath(statPath); pct != 15.0 {
		t.Fatalf("Expected 15.0 on initial baseline sample, got %f", pct)
	}

	// Second sample: delta total = 200, delta idle = 150 -> busy = 50/200 = 25.0%
	_ = os.WriteFile(statPath, []byte("cpu  130 0 120 950 0 0 0 0\n"), 0o600)
	if pct := rm.sampleLinuxCPUFromPath(statPath); math.Abs(pct-25.0) > 0.01 {
		t.Fatalf("Expected 25.0%% CPU utilization, got %.2f%%", pct)
	}
}

"""Read-only recognition of two Vortex prompt candidates. No click API."""
from __future__ import annotations

import base64
import os
from pathlib import Path
import subprocess

MESSAGES = {
    "no-vortex": "No Vortex window found. Open Vortex and try Scan again.",
    "no-match": "No supported English prompt recognized. Leave anything unfamiliar untouched.",
    "ambiguous": "More than one prompt matched. Review the prompts in Vortex.",
    "rating": "Candidate: dismiss the collection feedback prompt without rating. No action taken.",
    "tip": "Candidate: close the one-time instructions tip. No action taken.",
    "unavailable": "Could not read the Vortex window. No action taken.",
}

# Fixed command only: no user text, app text, or paths are interpolated as code.
SCAN = r"""
$ErrorActionPreference='Stop'
function Find-Candidate($root, $pidToMatch) {
    $ae=[System.Windows.Automation.AutomationElement]
    $scope=[System.Windows.Automation.TreeScope]::Descendants
    $walker=[System.Windows.Automation.TreeWalker]::ControlViewWalker
    $button=[System.Windows.Automation.ControlType]::Button
    $c=[System.Windows.Automation.PropertyCondition]::new($ae::ControlTypeProperty,$button)
    $visit=@{}
    foreach ($node in $root.FindAll($scope,$c)) {
        if ($node.Current.IsOffscreen -or -not $node.Current.IsEnabled -or $node.Current.ProcessId -ne $pidToMatch) { continue }
        $label=$node.Current.Name.Trim()
        if ($label -cnotin @('Close','Dismiss')) { continue }
        $parent=$node
        for ($depth=0; $depth -lt 6; $depth++) {
            $parent=$walker.GetParent($parent)
            if ($null -eq $parent -or $parent.Equals($root) -or $parent.Current.ProcessId -ne $pidToMatch) { break }
            $buttons=@($parent.FindAll($scope,$c) | Where-Object { -not $_.Current.IsOffscreen })
            if ($buttons.Count -gt 3) { break }
            $names=@($buttons | ForEach-Object { $_.Current.Name.Trim() })
            if (@($buttons | Where-Object { -not $_.Current.IsEnabled -or $_.Current.ProcessId -ne $pidToMatch }).Count) { continue }
            if ($label -ceq 'Close' -and $names.Count -eq 2 -and 'Take me to instructions' -cin $names -and 'Close' -cin $names) {
                $ancestorRole=[string]$parent.GetCurrentPropertyValue($ae::AriaRoleProperty)
                if ($ancestorRole -ceq 'dialog' -or $parent.Current.ControlType -eq [System.Windows.Automation.ControlType]::Window) {
                    $visit[($node.GetRuntimeId() -join ',')]='tip'; break
                }
            }
            if ($label -ceq 'Dismiss' -and $names.Count -eq 3 -and 'Yes' -cin $names -and 'No' -cin $names -and 'Dismiss' -cin $names) {
                $question=[System.Windows.Automation.PropertyCondition]::new($ae::NameProperty,'Did the Collection work for you?')
                $same=$parent.FindFirst($scope,$question)
                if ($null -ne $same -and -not $same.Current.IsOffscreen -and $same.Current.ProcessId -eq $pidToMatch) {
                    $visit[($node.GetRuntimeId() -join ',')]='rating'; break
                }
            }
        }
    }
    $visit.Values
}
try {
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    $windows=@(Get-Process -Name Vortex -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 })
    if ($windows.Count -eq 0) { 'no-vortex'; exit 0 }
    $result=@(foreach($app in $windows) {
        $root=[System.Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
        if ($null -ne $root -and $root.Current.ProcessId -eq $app.Id) { Find-Candidate $root $app.Id }
    })
    if ($result.Count -gt 1) { 'ambiguous' }
    elseif ($result.Count -eq 1) { $result[0] }
    else { 'no-match' }
} catch { 'unavailable' }
"""


def scan_vortex() -> str:
    if os.name != "nt":
        return "unavailable"
    shell = (
        Path(os.environ.get("SystemRoot", r"C:\Windows"))
        / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"
    )
    encoded = base64.b64encode(SCAN.encode("utf-16-le")).decode("ascii")
    try:
        result = subprocess.run(
            [str(shell), "-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
            stdin=subprocess.DEVNULL, capture_output=True, timeout=7, check=False,
            text=True, encoding="utf-8", errors="replace", creationflags=subprocess.CREATE_NO_WINDOW,
        )
    except (OSError, subprocess.TimeoutExpired):
        return "unavailable"
    code = result.stdout.strip()
    return code if result.returncode == 0 and code in MESSAGES else "unavailable"

#!/bin/bash
# Connects CleanMac to the unmodified Mole engine.
#
#   bridge.sh <engine> scan  <clean|purge|installer>
#   bridge.sh <engine> scan  uninstall <app path>
#   bridge.sh <engine> scan  optimize
#   bridge.sh <engine> apply <clean|purge|installer|trash>       reads $CLEANMAC_APPROVED
#   bridge.sh <engine> apply uninstall <app path>                reads $CLEANMAC_APPROVED
#   bridge.sh <engine> apply optimize <task>...
#
# How clean and purge stay safe: the engine runs in dry-run mode for scan AND
# for apply. On apply, one removal at a time is switched to real, and only when
# the engine itself reaches that path again, all its own guards passed, and the
# path and its inode are on the approved list. Anything this file does not know
# about, including package-manager commands, therefore stays a preview.
#
# Output: NUL-separated records, each "<field count>\0<field>\0...".
#   R kind path identity bytes known section label selected   a scanned item
#   D path                                                    removed
#   S path reason                                             kept
#   T task name description needs_admin                       an optimize task
#   O task outcome detail                                     an optimize result
#   N code text                                               a note
#   E status                                                  always last
set -euo pipefail

[[ $# -ge 3 ]] || { echo "usage: bridge.sh <engine> <scan|apply> <module> [args]" >&2; exit 64; }
readonly CM_ENGINE="$1" CM_MODE="$2" CM_MODULE="$3"
shift 3
CM_ARGS=("$@")
# Sourced scripts would otherwise see these arguments as their own.
set --

[[ "$CM_MODE" == scan || "$CM_MODE" == apply ]] || { echo "unknown mode: $CM_MODE" >&2; exit 64; }

# Records go to fd 8; whatever the engine prints for a terminal is dropped.
exec 8>&1 1> /dev/null

CM_IDENTITY=""
CM_REMOVED=0
CM_REMOVED_KB=0
CM_APPROVED=$'\n'

cm_emit() { printf '%s\0' "$#" "$@" >&8; }

# kind path bytes known section label selected
cm_row() {
    local bytes="$3" known="$4"
    [[ "$bytes" =~ ^[0-9]+$ ]] || { bytes=0; known=false; }
    mole_path_identity "$2" CM_IDENTITY
    cm_emit R "$1" "$2" "$CM_IDENTITY" "$bytes" "$known" "$5" "$6" "$7"
}

cm_kb_to_bytes() {
    if [[ "${1:-}" =~ ^[0-9]+$ ]]; then printf '%s' "$((10#$1 * 1024))"; else printf 'unknown'; fi
}

cm_load_approved() {
    [[ "$CM_MODE" == apply ]] || return 0
    local identity path
    [[ -f "${CLEANMAC_APPROVED:-}" ]] || { echo "approved list is missing" >&2; exit 65; }
    while IFS= read -r -d '' identity && IFS= read -r -d '' path; do
        CM_APPROVED+="$identity"$'\t'"$path"$'\n'
    done < "$CLEANMAC_APPROVED"
}

# True only when this exact path is approved and is still the scanned object.
# Sets CM_IDENTITY.
cm_approved() {
    [[ "$CM_MODE" == apply && "$CM_APPROVED" == *$'\t'"$1"$'\n'* ]] || return 1
    mole_path_identity "$1" CM_IDENTITY
    [[ "$CM_APPROVED" == *$'\n'"$CM_IDENTITY"$'\t'"$1"$'\n'* ]] && return 0
    cm_emit S "$1" changed
    return 1
}

# Keeps the engine's function under cm_engine_<name>. A function that is gone
# means the engine changed, so stop instead of guessing.
cm_need() {
    local name
    for name in "$@"; do
        declare -F "$name" > /dev/null || { echo "engine changed: $name is missing" >&2; exit 70; }
    done
}
cm_wrap() {
    local name
    cm_need "$@"
    for name in "$@"; do eval "cm_engine_$(declare -f "$name")"; done
}
cm_skip() {
    local name
    for name in "$@"; do
        if declare -F "$name" > /dev/null; then eval "$name() { return 0; }"; fi
    done
}

# CleanMac never uses administrator rights.
cm_no_admin() {
    adopt_sudo_session() { return 1; }
    has_sudo_session() { return 1; }
    ensure_sudo_session() { return 1; }
    request_sudo_access() { return 1; }
    sudo() { return 1; }
}

# The one place where a clean or purge removal becomes real.
# Same arguments as the engine's safe_remove; the caller checked cm_approved.
cm_remove() {
    local path="$1" size_kb="${3:-}" deadline="${4:-}"
    local parent="${5:-}" parent_id="${6:-}" target_id="${7:-}"
    local approved_identity="$CM_IDENTITY" rc=0
    if [[ -z "$parent" ]]; then
        if ! _mole_snapshot_path_identity "$path"; then
            cm_emit S "$path" changed
            return 1
        fi
        parent="$_MOLE_PATH_SNAPSHOT_PARENT"
        parent_id="$_MOLE_PATH_SNAPSHOT_PARENT_ID"
        target_id="$_MOLE_PATH_SNAPSHOT_TARGET_ID"
    fi
    if [[ ! -L "$path" && "inode:$target_id" != "$approved_identity" ]]; then
        cm_emit S "$path" changed
        return 1
    fi
    local MOLE_DRY_RUN=0
    cm_engine_safe_remove "$path" true "$size_kb" "$deadline" "$parent" "$parent_id" "$target_id" || rc=$?
    if [[ $rc -eq 0 && ! -e "$path" && ! -L "$path" ]]; then
        CM_REMOVED=$((CM_REMOVED + 1))
        [[ ! "$size_kb" =~ ^[0-9]+$ ]] || CM_REMOVED_KB=$((CM_REMOVED_KB + size_kb))
        cm_emit D "$path"
        return 0
    fi
    if mole_rc_timeout "$rc"; then
        # One slow item is a failed item, not a reason to stop the run.
        cm_emit S "$path" timeout
        return 1
    fi
    cm_emit S "$path" refused
    [[ $rc -ne 0 ]] || rc=1
    return "$rc"
}

# Scans stay out of the history shared with the Mole CLI. An apply runs the
# engine as a dry run, so its session is relabelled and gets the real totals.
cm_wrap_session_log() {
    if [[ "$CM_MODE" == scan ]]; then
        export MO_NO_OPLOG=1
        return 0
    fi
    cm_wrap log_operation_session_start log_operation_session_end
    log_operation_session_start() {
        local MOLE_DRY_RUN=0
        cm_engine_log_operation_session_start "$@"
    }
    log_operation_session_end() {
        cm_engine_log_operation_session_end "$1" "$CM_REMOVED" "$CM_REMOVED_KB"
    }
}

cm_wrap_safe_remove() {
    cm_wrap safe_remove
    cm_need _mole_snapshot_path_identity mole_rc_timeout
    safe_remove() {
        if cm_approved "$1"; then
            cm_remove "$@"
            return $?
        fi
        cm_engine_safe_remove "$@"
    }
}

case "$CM_MODULE" in
    clean | purge) export MOLE_DRY_RUN=1 ;;
    installer | trash) export MOLE_DELETE_MODE=trash ;;
    uninstall)
        export MOLE_DELETE_MODE=trash
        [[ "$CM_MODE" == apply ]] || export MOLE_DRY_RUN=1
        ;;
    optimize) ;;
    *) echo "unknown module: $CM_MODULE" >&2; exit 64 ;;
esac

cm_status=0
case "$CM_MODULE" in
    clean)
        source "$CM_ENGINE/bin/clean.sh"
        cm_load_approved
        cm_no_admin
        cm_wrap_session_log
        cm_wrap_safe_remove
        cm_wrap record_dry_run_cleanup_target append_dry_run_cleanup_target
        cm_need _safe_clean_impl mole_record_user_sink_dry_run_target _record_file_ops_dry_run_target \
            process_container_cache start_cleanup perform_cleanup
        # Review-only reports, and Homebrew's own cleanup, which cannot be
        # approved file by file. Skipping them saves up to minutes.
        cm_skip clean_homebrew clean_local_snapshots check_large_file_candidates \
            show_project_artifact_hint_notice show_user_launch_agent_hint_notice clean_dev_orphan_servers

        # The engine previews every candidate through this function. Rows from
        # the three callers below are the ones a real run removes with
        # safe_remove; any other row needs sudo or an owner command.
        record_dry_run_cleanup_target() {
            local kind=review caller="${FUNCNAME[1]:-}" label=""
            case "$caller" in
                _safe_clean_impl) kind=delete label="${description:-}" ;;
                mole_record_user_sink_dry_run_target) kind=delete ;;
                _record_file_ops_dry_run_target)
                    [[ "${FUNCNAME[2]:-}" != cm_engine_safe_remove ]] || kind=delete
                    ;;
            esac
            if [[ "$kind" == delete ]] && cm_approved "$1"; then
                local parent="" parent_id="" target_id=""
                if [[ "$caller" == _safe_clean_impl && "${_MOLE_SAFE_CLEAN_BOUND_PATH:-}" == "$1" ]]; then
                    parent="$_MOLE_SAFE_CLEAN_EXPECTED_PARENT"
                    parent_id="$_MOLE_SAFE_CLEAN_EXPECTED_PARENT_ID"
                    target_id="$_MOLE_SAFE_CLEAN_EXPECTED_TARGET_ID"
                fi
                cm_remove "$1" true "${2:-}" "" "$parent" "$parent_id" "$target_id"
                return $?
            fi
            cm_engine_record_dry_run_cleanup_target "$@" || return $?
            [[ "$CM_MODE" == apply ]] ||
                cm_row "$kind" "$1" "$(cm_kb_to_bytes "${2:-}")" "${4:-true}" "${CURRENT_SECTION:-}" "$label" true
        }
        append_dry_run_cleanup_target() {
            if [[ "${FUNCNAME[1]:-}" != process_container_cache ]]; then
                cm_engine_append_dry_run_cleanup_target "$@"
                return $?
            fi
            if cm_approved "$1"; then
                cm_remove "$1" true "${2:-}"
                return $?
            fi
            [[ "$CM_MODE" == apply ]] ||
                cm_row delete "$1" "$(cm_kb_to_bytes "${2:-}")" "${4:-true}" "${CURRENT_SECTION:-}" "" true
        }

        DRY_RUN=true
        # Leave the CLI's own exported preview alone.
        CLEAN_PREVIEW_FINAL_FILE="$(create_temp_file)"
        start_cleanup
        perform_cleanup || cm_status=$?
        ;;

    purge)
        export MOLE_SKIP_MAIN=1
        source "$CM_ENGINE/bin/purge.sh"
        cm_load_approved
        cm_no_admin
        cm_wrap_session_log
        cm_wrap_safe_remove
        cm_need start_purge perform_purge clean_project_artifacts _record_file_ops_dry_run_target
        # Called by the dry-run branch of safe_remove. The item_* arrays belong
        # to clean_project_artifacts, which is still on the call stack.
        record_dry_run_cleanup_target() {
            [[ "$CM_MODE" == scan && "${FUNCNAME[2]:-}" == cm_engine_safe_remove ]] || return 0
            local kind=delete known=true
            # The engine asks separately before it touches cloud folders.
            [[ "${item_cloud_flags[idx]:-false}" != true ]] || kind=review
            [[ "${item_size_unknown_flags[idx]:-false}" != true ]] || known=false
            cm_row "$kind" "$1" "$(cm_kb_to_bytes "${2:-}")" "$known" "${item_project_paths[idx]:-}" "${menu_options[idx]:-}" true
        }
        start_purge
        perform_purge || cm_status=$?
        ;;

    installer)
        # installer.sh has no "sourced" guard except its test mode.
        export MOLE_TEST_MODE=1
        source "$CM_ENGINE/bin/installer.sh"
        unset MOLE_TEST_MODE
        cm_load_approved
        cm_no_admin
        cm_need collect_installers build_installer_delete_plan execute_installer_delete_plan mole_delete
        [[ "$CM_MODE" == apply ]] || export MO_NO_OPLOG=1
        collect_installers || cm_status=$?
        [[ $cm_status -ne 1 ]] || cm_status=0 # 1 means nothing was found.
        if [[ "$CM_MODE" == scan ]]; then
            for ((i = 0; i < ${#INSTALLER_PATHS[@]}; i++)); do
                cm_row delete "${INSTALLER_PATHS[i]}" "${INSTALLER_SIZES[i]}" true "${INSTALLER_SOURCES[i]}" "" false
            done
        else
            cm_selected=()
            for ((i = 0; i < ${#INSTALLER_PATHS[@]}; i++)); do
                if cm_approved "${INSTALLER_PATHS[i]}"; then cm_selected+=("$i"); fi
            done
            if [[ ${#cm_selected[@]} -gt 0 ]]; then
                log_operation_session_start installer
                if build_installer_delete_plan "${cm_selected[@]}"; then
                    execute_installer_delete_plan || true
                fi
                for i in "${cm_selected[@]}"; do
                    if [[ -e "${INSTALLER_PATHS[i]}" || -L "${INSTALLER_PATHS[i]}" ]]; then
                        cm_emit S "${INSTALLER_PATHS[i]}" refused
                    else
                        cm_emit D "${INSTALLER_PATHS[i]}"
                    fi
                done
                log_operation_session_end installer "$total_deleted" "$((estimated_freed_bytes / 1024))"
            fi
        fi
        ;;

    trash)
        [[ "$CM_MODE" == apply ]] || exit 64
        source "$CM_ENGINE/lib/core/common.sh"
        trap cleanup_temp_files EXIT
        export MOLE_CURRENT_COMMAND=analyze
        cm_load_approved
        cm_no_admin
        cm_need mole_delete mole_deletion_identity
        # The engine protects ~/Library/Keychains and the like, but not the
        # folders that hold them, nor the standard folders of the account.
        cm_is_home_folder() {
            case "$1" in
                "$HOME" | "$HOME"/Library | "$HOME"/Applications | "$HOME"/Desktop | "$HOME"/Documents | "$HOME"/Downloads | \
                    "$HOME"/Movies | "$HOME"/Music | "$HOME"/Pictures | "$HOME"/Public | "$HOME"/.Trash) return 0 ;;
                "$HOME"/Library/*/*) return 1 ;;
                "$HOME"/Library/*) return 0 ;;
            esac
            return 1
        }
        while IFS= read -r -d '' _ && IFS= read -r -d '' cm_path; do
            if cm_is_home_folder "$cm_path"; then cm_emit S "$cm_path" refused; continue; fi
            cm_approved "$cm_path" || continue
            cm_expected="$(mole_deletion_identity "$cm_path")" || { cm_emit S "$cm_path" changed; continue; }
            if [[ ! -L "$cm_path" && "inode:${cm_expected%:*}" != "$CM_IDENTITY" ]]; then
                cm_emit S "$cm_path" changed
            elif mole_delete "$cm_path" false "$cm_expected" && [[ ! -e "$cm_path" && ! -L "$cm_path" ]]; then
                cm_emit D "$cm_path"
            else
                cm_emit S "$cm_path" refused
            fi
        done < "$CLEANMAC_APPROVED"
        ;;

    uninstall)
        [[ ${#CM_ARGS[@]} -eq 1 ]] || exit 64
        source "$CM_ENGINE/bin/uninstall.sh"
        cm_load_approved
        cm_no_admin
        [[ "$CM_MODE" == apply ]] || export MO_NO_OPLOG=1
        cm_need scan_applications load_applications uninstall_app_index_for_path batch_uninstall_applications \
            _batch_preview_and_confirm _batch_render_summary _uninstall_prepare_data_review \
            _uninstall_apply_data_selection _uninstall_container_is_stub decode_file_list
        # The engine explains a refused app only through these two.
        cm_wrap log_warning log_error
        log_warning() { cm_emit N engine "$*"; cm_engine_log_warning "$@"; }
        log_error() { cm_emit N engine "$*"; cm_engine_log_error "$@"; }

        export MOLE_CURRENT_COMMAND=uninstall
        MOLE_UNINSTALL_FAILED_APPS=0
        # Only data stored under the app's own bundle ID starts selected.
        MOLE_UNINSTALL_WITH_DATA=own
        CM_PLAN=()

        cm_uninstall_row() {
            local path="$1" kind="$2" section="$3" selected="$4" bytes=unknown
            # Measuring another app's container makes macOS ask for permission.
            if ! mole_sizing_would_ask_for_app_data "$path"; then
                bytes="$(cm_kb_to_bytes "$(get_path_size_kb "$path" "" readable 2> /dev/null || true)")"
            fi
            cm_row "$kind" "$path" "$bytes" true "$section" "" "$selected"
        }

        # Replaces the terminal preview and its Enter prompt. Everything it
        # reads belongs to batch_uninstall_applications, its caller.
        _batch_preview_and_confirm() {
            local -a _review_original_details=("${app_details[@]}")
            local -a _review_auto_files=() _review_personal_files=() _review_app_sizes=()
            local -a _review_personal_paths=() _review_selected_paths=()
            local -a _MOLE_PREVIEW_SIZE_KEYS=() _MOLE_PREVIEW_SIZE_VALS=()
            _uninstall_prepare_data_review || return $?
            local app_name app_path rest path selected
            IFS='|' read -r app_name app_path rest <<< "${app_details[0]}"

            if [[ ${#brew_cask_apps[@]} -gt 0 ]]; then
                cm_emit N homebrew "$(cut -d'|' -f10 <<< "${app_details[0]}")"
                return 4
            elif [[ ${#sudo_apps[@]} -gt 0 ]]; then
                cm_emit N admin ""
                return 4
            fi

            if [[ "$CM_MODE" == scan ]]; then
                [[ ${#running_apps[@]} -eq 0 ]] || cm_emit N running ""
                cm_row delete "$app_path" "$(cm_kb_to_bytes "${_review_app_sizes[0]}")" true app "$app_name" true
                while IFS= read -r path; do
                    [[ -z "$path" ]] || cm_uninstall_row "$path" delete leftover true
                done <<< "${_review_auto_files[0]}"
                for path in "${_review_personal_paths[@]+"${_review_personal_paths[@]}"}"; do
                    selected=false
                    if mole_identity_in_list "$path" "${_review_selected_paths[@]+"${_review_selected_paths[@]}"}"; then selected=true; fi
                    cm_uninstall_row "$path" delete data "$selected"
                done
                local system_files
                system_files="$(decode_file_list "$(cut -d'|' -f12 <<< "${app_details[0]}")" "$app_name")"
                while IFS= read -r path; do
                    [[ -z "$path" ]] || cm_uninstall_row "$path" review system false
                done <<< "$system_files"
                return 4
            fi

            cm_approved "$app_path" || return 4
            # Narrow the fresh plan to the approved files; nothing is added.
            local kept=""
            while IFS= read -r path; do
                if [[ -n "$path" ]] && cm_approved "$path"; then kept="$(append_line "$kept" "$path")"; CM_PLAN+=("$path"); fi
            done <<< "${_review_auto_files[0]}"
            _review_auto_files[0]="$kept"
            _review_selected_paths=()
            for path in "${_review_personal_paths[@]+"${_review_personal_paths[@]}"}"; do
                if cm_approved "$path"; then _review_selected_paths+=("$path"); CM_PLAN+=("$path"); fi
            done
            _uninstall_apply_data_selection || return $?
            export MOLE_UNINSTALL_MODE=1
        }

        _batch_render_summary() {
            local item path detail
            for item in "${success_items[@]+"${success_items[@]}"}"; do cm_emit D "$item"; done
            for item in "${failed_items[@]+"${failed_items[@]}"}"; do
                detail="${item#*:}"
                cm_emit S "${CM_ARGS[0]}" "${detail%%:*}"
            done
            for path in "${CM_PLAN[@]+"${CM_PLAN[@]}"}"; do
                if [[ ! -e "$path" && ! -L "$path" ]] || _uninstall_container_is_stub "$path"; then
                    cm_emit D "$path"
                else
                    cm_emit S "$path" refused
                fi
            done
            [[ ${#running_at_uninstall_apps[@]} -eq 0 ]] || cm_emit N still_running ""
            [[ ${#system_extension_warning_apps[@]} -eq 0 ]] || cm_emit N system_extension ""
        }

        cm_apps_file="$(scan_applications)"
        load_applications "$cm_apps_file"
        rm -f "$cm_apps_file" "$cm_apps_file.inventory"
        if cm_index="$(uninstall_app_index_for_path "${CM_ARGS[0]}")"; then
            selected_apps=("${apps_data[cm_index]}")
            log_operation_session_start uninstall
            batch_uninstall_applications || cm_status=$?
            [[ $MOLE_UNINSTALL_FAILED_APPS -eq 0 ]] || cm_status=1
        else
            cm_emit N not_found ""
        fi
        ;;

    optimize)
        source "$CM_ENGINE/lib/core/common.sh"
        source "$CM_ENGINE/lib/core/sudo.sh"
        SCRIPT_DIR="$CM_ENGINE"
        for cm_lib in optimize/diagnostics optimize/maintenance optimize/catalog optimize/tasks check/health_json manage/whitelist; do
            source "$CM_ENGINE/lib/$cm_lib.sh"
        done
        trap cleanup_temp_files EXIT
        cm_no_admin
        cm_need execute_optimization optimize_catalog_index_for optimize_outcomes_reset load_whitelist
        if [[ "$CM_MODE" == scan ]]; then
            for ((i = 0; i < ${#MOLE_OPTIMIZE_ACTIONS[@]}; i++)); do
                cm_admin=false
                case "${MOLE_OPTIMIZE_ACTIONS[i]}" in
                    network_optimization | network_stack_optimize | disk_permissions_repair | \
                        spotlight_index_optimize | periodic_maintenance) cm_admin=true ;;
                esac
                cm_emit T "${MOLE_OPTIMIZE_ACTIONS[i]}" "${MOLE_OPTIMIZE_HEALTH_NAMES[i]}" "${MOLE_OPTIMIZE_DESCRIPTIONS[i]}" "$cm_admin"
            done
        else
            export MOLE_CURRENT_COMMAND=optimize MOLE_OPTIMIZE_SUDO_AVAILABLE=false
            load_whitelist optimize
            optimize_outcomes_reset
            cm_log="$(create_temp_file)"
            log_operation_session_start optimize
            cm_applied=0
            trap 'log_operation_session_end optimize "$cm_applied" 0; cleanup_temp_files' EXIT
            for cm_task in "${CM_ARGS[@]+"${CM_ARGS[@]}"}"; do
                optimize_catalog_index_for "$cm_task" > /dev/null || { echo "unknown task: $cm_task" >&2; exit 64; }
                # Not in a condition: the engine runs its tasks under errexit.
                execute_optimization "$cm_task" > "$cm_log"
                cm_outcome="${MOLE_OPTIMIZE_RESULT_OUTCOMES[${#MOLE_OPTIMIZE_RESULT_OUTCOMES[@]} - 1]}"
                case "$cm_outcome" in
                    applied) cm_applied=$((cm_applied + 1)); log_operation optimize REBUILT "$cm_task" "task outcome" ;;
                    failed) log_operation optimize TASK_FAILED "$cm_task" "task outcome" ;;
                esac
                cm_emit O "$cm_task" "$cm_outcome" "$(head -c 2000 "$cm_log")"
            done
        fi
        ;;
esac

cm_emit E "$cm_status"

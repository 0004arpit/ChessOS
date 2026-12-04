
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "archive_months": {
                  Row: {
                    "account_id": string,"etag": string | null,"game_count": number,"last_fetched_at": string | null,"status": Database["public"]['Enums']["archive_status"],"user_id": string,"year_month": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"etag"?: string | null,"game_count"?: number,"last_fetched_at"?: string | null,"status"?: Database["public"]['Enums']["archive_status"],"user_id": string,"year_month": string
                  }
                  Update: {
                    "account_id"?: string,"etag"?: string | null,"game_count"?: number,"last_fetched_at"?: string | null,"status"?: Database["public"]['Enums']["archive_status"],"user_id"?: string,"year_month"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "archive_months_account_id_user_id_fkey"
      columns: ["account_id","user_id"]
isOneToOne: false
      referencedRelation: "chess_accounts"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "archive_months_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"chess_accounts": {
                  Row: {
                    "created_at": string,"id": string,"last_synced_at": string | null,"platform": Database["public"]['Enums']["chess_platform"],"user_id": string,"username": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"last_synced_at"?: string | null,"platform"?: Database["public"]['Enums']["chess_platform"],"user_id": string,"username": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"last_synced_at"?: string | null,"platform"?: Database["public"]['Enums']["chess_platform"],"user_id"?: string,"username"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "chess_accounts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"game_analysis": {
                  Row: {
                    "accuracy_black": number | null,"accuracy_white": number | null,"best_moves": (string)[],"classes": (number)[],"created_at": string,"critical": NonNullable<Json>,"depth": number,"engine_id": string,"evals": (number)[],"game_id": string,"summary": Json | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accuracy_black"?: number | null,"accuracy_white"?: number | null,"best_moves": (string)[],"classes": (number)[],"created_at"?: string,"critical"?: NonNullable<Json>,"depth": number,"engine_id": string,"evals": (number)[],"game_id": string,"summary"?: Json | null,"user_id": string
                  }
                  Update: {
                    "accuracy_black"?: number | null,"accuracy_white"?: number | null,"best_moves"?: (string)[],"classes"?: (number)[],"created_at"?: string,"critical"?: NonNullable<Json>,"depth"?: number,"engine_id"?: string,"evals"?: (number)[],"game_id"?: string,"summary"?: Json | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "game_analysis_game_id_user_id_fkey"
      columns: ["game_id","user_id"]
isOneToOne: false
      referencedRelation: "games"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "game_analysis_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"games": {
                  Row: {
                    "account_id": string | null,"analysis_status": Database["public"]['Enums']["analysis_status"],"black_rating": number | null,"black_username": string | null,"created_at": string,"eco": string | null,"id": string,"opening": string | null,"pgn": string,"platform_game_url": string | null,"played_at": string,"ply_count": number,"result": Database["public"]['Enums']["game_result"],"time_class": Database["public"]['Enums']["time_class"],"time_control": string | null,"user_color": Database["public"]['Enums']["piece_color"],"user_id": string,"white_rating": number | null,"white_username": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"analysis_status"?: Database["public"]['Enums']["analysis_status"],"black_rating"?: number | null,"black_username"?: string | null,"created_at"?: string,"eco"?: string | null,"id"?: string,"opening"?: string | null,"pgn": string,"platform_game_url"?: string | null,"played_at": string,"ply_count": number,"result": Database["public"]['Enums']["game_result"],"time_class": Database["public"]['Enums']["time_class"],"time_control"?: string | null,"user_color": Database["public"]['Enums']["piece_color"],"user_id": string,"white_rating"?: number | null,"white_username"?: string | null
                  }
                  Update: {
                    "account_id"?: string | null,"analysis_status"?: Database["public"]['Enums']["analysis_status"],"black_rating"?: number | null,"black_username"?: string | null,"created_at"?: string,"eco"?: string | null,"id"?: string,"opening"?: string | null,"pgn"?: string,"platform_game_url"?: string | null,"played_at"?: string,"ply_count"?: number,"result"?: Database["public"]['Enums']["game_result"],"time_class"?: Database["public"]['Enums']["time_class"],"time_control"?: string | null,"user_color"?: Database["public"]['Enums']["piece_color"],"user_id"?: string,"white_rating"?: number | null,"white_username"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "games_account_id_user_id_fkey"
      columns: ["account_id","user_id"]
isOneToOne: false
      referencedRelation: "chess_accounts"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "games_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"import_leases": {
                  Row: {
                    "acquired_at": string | null,"expires_at": string | null,"holder_user_id": string | null,"slot": number
                  }
                  ComputedFields: never
                  Insert: {
                    "acquired_at"?: string | null,"expires_at"?: string | null,"holder_user_id"?: string | null,"slot": number
                  }
                  Update: {
                    "acquired_at"?: string | null,"expires_at"?: string | null,"holder_user_id"?: string | null,"slot"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "import_leases_holder_user_id_fkey"
      columns: ["holder_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"position_cache": {
                  Row: {
                    "best_move": string | null,"created_at": string,"depth": number,"engine_id": string,"eval": number,"fen_key": number,"id": number,"owner_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "best_move"?: string | null,"created_at"?: string,"depth": number,"engine_id": string,"eval": number,"fen_key": number,"id"?: never,"owner_id"?: string | null
                  }
                  Update: {
                    "best_move"?: string | null,"created_at"?: string,"depth"?: number,"engine_id"?: string,"eval"?: number,"fen_key"?: number,"id"?: never,"owner_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "position_cache_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"display_name": string | null,"games_quota": number,"id": string,"role": Database["public"]['Enums']["user_role"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name"?: string | null,"games_quota"?: number,"id": string,"role"?: Database["public"]['Enums']["user_role"],"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string | null,"games_quota"?: number,"id"?: string,"role"?: Database["public"]['Enums']["user_role"],"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"puzzle_reviews": {
                  Row: {
                    "difficulty": number,"due_at": string,"ease_factor": number,"interval_days": number,"lapses": number,"last_outcome": string | null,"last_review_at": string | null,"last_time_ms": number | null,"puzzle_id": string,"reps": number,"stability": number,"state": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "difficulty"?: number,"due_at"?: string,"ease_factor"?: number,"interval_days"?: number,"lapses"?: number,"last_outcome"?: string | null,"last_review_at"?: string | null,"last_time_ms"?: number | null,"puzzle_id": string,"reps"?: number,"stability"?: number,"state"?: number,"user_id": string
                  }
                  Update: {
                    "difficulty"?: number,"due_at"?: string,"ease_factor"?: number,"interval_days"?: number,"lapses"?: number,"last_outcome"?: string | null,"last_review_at"?: string | null,"last_time_ms"?: number | null,"puzzle_id"?: string,"reps"?: number,"stability"?: number,"state"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "puzzle_reviews_puzzle_id_user_id_fkey"
      columns: ["puzzle_id","user_id"]
isOneToOne: false
      referencedRelation: "puzzle_queue"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "puzzle_reviews_puzzle_id_user_id_fkey"
      columns: ["puzzle_id","user_id"]
isOneToOne: false
      referencedRelation: "puzzles"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "puzzle_reviews_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"puzzles": {
                  Row: {
                    "created_at": string,"fen": string,"game_id": string,"id": string,"motif": Database["public"]['Enums']["tactic_motif"] | null,"played_move": string | null,"ply": number,"setup_move": string | null,"solution": (string)[],"user_id": string,"win_swing": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"fen": string,"game_id": string,"id"?: string,"motif"?: Database["public"]['Enums']["tactic_motif"] | null,"played_move"?: string | null,"ply": number,"setup_move"?: string | null,"solution": (string)[],"user_id": string,"win_swing"?: number | null
                  }
                  Update: {
                    "created_at"?: string,"fen"?: string,"game_id"?: string,"id"?: string,"motif"?: Database["public"]['Enums']["tactic_motif"] | null,"played_move"?: string | null,"ply"?: number,"setup_move"?: string | null,"solution"?: (string)[],"user_id"?: string,"win_swing"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "puzzles_game_id_user_id_fkey"
      columns: ["game_id","user_id"]
isOneToOne: false
      referencedRelation: "games"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "puzzles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"rate_limits": {
                  Row: {
                    "bucket": string,"count": number,"user_id": string,"window_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bucket": string,"count"?: number,"user_id": string,"window_start": string
                  }
                  Update: {
                    "bucket"?: string,"count"?: number,"user_id"?: string,"window_start"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rate_limits_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"tactic_events": {
                  Row: {
                    "created_at": string,"detector_version": number,"eval_swing": number,"game_id": string,"id": number,"motif": Database["public"]['Enums']["tactic_motif"],"ply": number,"role": Database["public"]['Enums']["tactic_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"detector_version": number,"eval_swing": number,"game_id": string,"id"?: never,"motif": Database["public"]['Enums']["tactic_motif"],"ply": number,"role": Database["public"]['Enums']["tactic_role"],"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"detector_version"?: number,"eval_swing"?: number,"game_id"?: string,"id"?: never,"motif"?: Database["public"]['Enums']["tactic_motif"],"ply"?: number,"role"?: Database["public"]['Enums']["tactic_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tactic_events_game_id_user_id_fkey"
      columns: ["game_id","user_id"]
isOneToOne: false
      referencedRelation: "games"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "tactic_events_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"weakness_scores": {
                  Row: {
                    "confidence": Database["public"]['Enums']["confidence_level"],"decayed_rate": number | null,"events": number,"found": number,"misses": number,"motif": Database["public"]['Enums']["tactic_motif"],"opportunities": number,"severity": number | null,"shrunk_score": number | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "confidence"?: Database["public"]['Enums']["confidence_level"],"decayed_rate"?: number | null,"events"?: number,"found"?: number,"misses"?: number,"motif": Database["public"]['Enums']["tactic_motif"],"opportunities"?: number,"severity"?: number | null,"shrunk_score"?: number | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "confidence"?: Database["public"]['Enums']["confidence_level"],"decayed_rate"?: number | null,"events"?: number,"found"?: number,"misses"?: number,"motif"?: Database["public"]['Enums']["tactic_motif"],"opportunities"?: number,"severity"?: number | null,"shrunk_score"?: number | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "weakness_scores_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "puzzle_queue": {
                  Row: {
                    "created_at": string,"due_at": string | null,"fen": string,"game_id": string,"has_review": boolean | null,"id": string,"is_due": boolean | null,"is_solved": boolean | null,"last_outcome": string | null,"last_review_at": string | null,"last_seen_at": string | null,"motif": Database["public"]['Enums']["tactic_motif"] | null,"new_created_at": string | null,"new_ply": number | null,"opponent": string | null,"played_at": string | null,"played_move": string | null,"ply": number,"reps": number | null,"setup_move": string | null,"solution": (string)[],"user_id": string,"win_swing": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "puzzles_game_id_user_id_fkey"
      columns: ["game_id","user_id"]
isOneToOne: false
      referencedRelation: "games"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "puzzles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "acquire_import_lease":
{ Args: { "p_ttl_seconds"?: number,"p_user_id": string }; Returns: number
                           },
"audit_public_grants":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"cleanup_rate_limits":
{ Args: { "p_older_than"?: string }; Returns: number
                           },
"hit_rate_limit":
{ Args: { "p_bucket": string,"p_max": number,"p_user_id": string,"p_window_seconds": number }; Returns: boolean
                           },
"insights_examples":
{ Args: { "p_per_motif"?: number }; Returns: {
              "eval_swing": number,"game_id": string,"motif": Database["public"]['Enums']["tactic_motif"],"opponent": string,"played_at": string,"ply": number,"role": Database["public"]['Enums']["tactic_role"]
            }[]
                           },
"insights_openings":
{ Args: Record<PropertyKey, never>; Returns: {
              "accuracy": number,"analyzed": number,"color": Database["public"]['Enums']["piece_color"],"draws": number,"eco": string,"games": number,"label": string,"losses": number,"wins": number
            }[]
                           },
"insights_overall":
{ Args: Record<PropertyKey, never>; Returns: {
              "accuracy": number,"accuracy_black": number,"accuracy_white": number,"acpl": number,"analyzed": number,"class_counts": (number)[],"games": number,"moves": number,"summarised": number
            }[]
                           },
"puzzle_counts":
{ Args: Record<PropertyKey, never>; Returns: {
              "due": number,"motif": Database["public"]['Enums']["tactic_motif"],"solved": number,"total": number
            }[]
                           },
"release_import_lease":
{ Args: { "p_slot": number,"p_user_id": string }; Returns: boolean
                           },
"replace_game_tactic_events":
{ Args: { "p_events": Json,"p_game_id": string,"p_user_id": string }; Returns: number
                           },
"user_overview":
{ Args: Record<PropertyKey, never>; Returns: {
              "accuracy_black": number,"accuracy_white": number,"analyzed": number,"games": number,"games_quota": number,"pending": number,"puzzles": number,"puzzles_due": number,"role": Database["public"]['Enums']["user_role"]
            }[]
                           }
          }
          Enums: {
            "analysis_status": "pending"|"queued"|"running"|"done"|"failed","archive_status": "pending"|"partial"|"complete"|"error","chess_platform": "chesscom"|"lichess","confidence_level": "low"|"medium"|"high","game_result": "win"|"loss"|"draw","piece_color": "white"|"black","tactic_motif": "hanging_piece"|"fork_or_double_attack"|"pin_or_skewer"|"back_rank"|"missed_mate"|"allowed_mate"|"missed_win"|"opening_blunder"|"endgame_blunder","tactic_role": "found"|"missed"|"allowed","time_class": "bullet"|"blitz"|"rapid"|"daily"|"classical","user_role": "user"|"admin"|"demo"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "analysis_status": ["pending", "queued", "running", "done", "failed"],"archive_status": ["pending", "partial", "complete", "error"],"chess_platform": ["chesscom", "lichess"],"confidence_level": ["low", "medium", "high"],"game_result": ["win", "loss", "draw"],"piece_color": ["white", "black"],"tactic_motif": ["hanging_piece", "fork_or_double_attack", "pin_or_skewer", "back_rank", "missed_mate", "allowed_mate", "missed_win", "opening_blunder", "endgame_blunder"],"tactic_role": ["found", "missed", "allowed"],"time_class": ["bullet", "blitz", "rapid", "daily", "classical"],"user_role": ["user", "admin", "demo"]
          }
        }
} as const
